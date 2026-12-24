import { and, asc, desc, eq, gte, sql } from "drizzle-orm";
import { z } from "zod";
import { withActor } from "@/db/actor";
import {
  financeMonths,
  ledgerCategories,
  ledgerEntries,
  ledgerFixedAmounts,
  locations,
  profiles,
} from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { kopecksToUah, toKopecks } from "@/server/cash-rules";
import { parseInput, ValidationError } from "@/server/errors";
import { type AppUser, requirePermission } from "@/server/guards";
import { isIsoDate, todayIso } from "@/utils/isoDate";
import { monthTitle, shiftMonth } from "@/utils/month";
import { fixedAmountsOn, fixedHistory, fixedRowOn } from "./expense-rules";
import { activeLocations, assertOpen, firstDay, monthField, parseAmount } from "./month";

/**
 * Витрати фінрезультату (D373). Змінні: записи з датою й коментарем. Постійні: сума з місяця, що
 * діє далі сама, а кожна зміна лишається в історії з причиною. Бачить і змінює лише власник.
 */

const uuid = z.uuid("Некоректний ідентифікатор.");
const COMMON_NAME = "Спільна";
const NOTE_MAX = 500;
/** На скільки місяців уперед можна запланувати зміну постійної суми. */
const MONTHS_AHEAD = 3;
const MONTHS_BACK = 12;

const note = z.string().trim().max(NOTE_MAX, "Коментар надто довгий.");

export type CategoryKind = "expense" | "income";

export type CategoryView = {
  id: string;
  name: string;
  kind: CategoryKind;
  isFixed: boolean;
  isActive: boolean;
  /** Має записи чи суми: таку статтю не видаляють, лише вимикають. */
  isUsed: boolean;
};

export type PlaceOption = { id: string; name: string };

type MonthQuery = { month?: string; today?: string };

export type ExpensesMonth = {
  month: string;
  currentMonth: string;
  today: string;
  closedAt: string | null;
};

async function resolveMonth(db: AnyPgDatabase, query: MonthQuery): Promise<ExpensesMonth> {
  const today = query.today ?? todayIso();
  const currentMonth = today.slice(0, 7);
  const parsed = monthField.safeParse(query.month);
  const month = parsed.success && parsed.data <= currentMonth ? parsed.data : currentMonth;
  const [closed] = await db
    .select({ closedAt: financeMonths.closedAt })
    .from(financeMonths)
    .where(eq(financeMonths.month, firstDay(month)));
  return { month, currentMonth, today, closedAt: closed?.closedAt.toISOString() ?? null };
}

async function loadCategories(db: AnyPgDatabase): Promise<CategoryView[]> {
  const [rows, entries, amounts] = await Promise.all([
    db
      .select()
      .from(ledgerCategories)
      .orderBy(asc(ledgerCategories.sort), asc(ledgerCategories.name)),
    db.selectDistinct({ id: ledgerEntries.categoryId }).from(ledgerEntries),
    db.selectDistinct({ id: ledgerFixedAmounts.categoryId }).from(ledgerFixedAmounts),
  ]);
  const used = new Set([...entries, ...amounts].map((row) => row.id));
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    kind: row.kind as CategoryKind,
    isFixed: row.repeatsMonthly,
    isActive: row.isActive,
    isUsed: used.has(row.id),
  }));
}

// --- Змінні витрати -------------------------------------------------------------------------

export type VariableEntry = {
  id: string;
  /** Порожня лише в сум за місяць, внесених до D373. */
  spentOn: string | null;
  categoryId: string;
  category: string;
  kind: CategoryKind;
  locationId: string | null;
  place: string;
  amount: string;
  note: string | null;
};

export type VariablePageData = ExpensesMonth & {
  entries: VariableEntry[];
  places: PlaceOption[];
  categories: CategoryView[];
  /** Суми місяця в копійках. */
  expenses: number;
  incomes: number;
  byPlace: { name: string; kopecks: number }[];
};

export async function getVariablePage(
  db: AnyPgDatabase,
  actor: AppUser,
  query: MonthQuery = {},
): Promise<VariablePageData> {
  requirePermission(actor, "finance", "read");
  const base = await resolveMonth(db, query);
  const [rows, places, categories] = await Promise.all([
    db
      .select({
        id: ledgerEntries.id,
        spentOn: ledgerEntries.spentOn,
        categoryId: ledgerEntries.categoryId,
        category: ledgerCategories.name,
        kind: ledgerCategories.kind,
        locationId: ledgerEntries.locationId,
        place: locations.name,
        amount: ledgerEntries.amount,
        note: ledgerEntries.note,
      })
      .from(ledgerEntries)
      .innerJoin(ledgerCategories, eq(ledgerCategories.id, ledgerEntries.categoryId))
      .leftJoin(locations, eq(locations.id, ledgerEntries.locationId))
      .where(eq(ledgerEntries.month, firstDay(base.month)))
      .orderBy(sql`${ledgerEntries.spentOn} desc nulls last`, desc(ledgerEntries.createdAt)),
    activeLocations(db),
    loadCategories(db),
  ]);
  const entries: VariableEntry[] = rows.map((row) => ({
    ...row,
    kind: row.kind as CategoryKind,
    place: row.place ?? COMMON_NAME,
  }));
  const total = (list: VariableEntry[]) =>
    list.reduce((sum, entry) => sum + toKopecks(entry.amount), 0);
  const expenses = entries.filter((entry) => entry.kind === "expense");
  return {
    ...base,
    entries,
    places,
    categories,
    expenses: total(expenses),
    incomes: total(entries.filter((entry) => entry.kind === "income")),
    byPlace: [...new Set([...places.map((place) => place.name), COMMON_NAME])]
      .map((name) => ({ name, kopecks: total(expenses.filter((entry) => entry.place === name)) }))
      .filter((place) => place.kopecks > 0),
  };
}

const entrySchema = z.object({
  spentOn: z.string().refine(isIsoDate, "Вкажіть дату витрати."),
  categoryId: z.uuid("Оберіть статтю."),
  locationId: uuid.nullable(),
  amount: z.string(),
  note,
});

export type EntryInput = z.input<typeof entrySchema>;

function readEntry(input: EntryInput, today: string) {
  const data = parseInput(entrySchema, input);
  if (data.spentOn > today) throw new ValidationError("Дата витрати не може бути в майбутньому.");
  const message = "Вкажіть суму, більшу за нуль.";
  if (data.amount.trim() === "") throw new ValidationError(message);
  const amount = parseAmount(data.amount, message);
  if (!(amount >= 0.005)) throw new ValidationError(message);
  return {
    month: firstDay(data.spentOn.slice(0, 7)),
    spentOn: data.spentOn,
    categoryId: data.categoryId,
    locationId: data.locationId,
    amount: amount.toFixed(2),
    note: data.note || null,
  };
}

/** Стаття запису має бути змінною; у вже внесеного запису стару статтю лишаємо. */
async function assertVariable(db: AnyPgDatabase, categoryId: string) {
  const [row] = await db.select().from(ledgerCategories).where(eq(ledgerCategories.id, categoryId));
  if (!row) throw new ValidationError("Статтю не знайдено.");
  if (row.repeatsMonthly) {
    throw new ValidationError(`«${row.name}» постійна: змініть її на вкладці «Постійні витрати».`);
  }
  if (!row.isActive) throw new ValidationError(`Статтю «${row.name}» вимкнено.`);
}

export async function addExpense(
  db: AnyPgDatabase,
  actor: AppUser,
  input: EntryInput,
  today: string = todayIso(),
): Promise<void> {
  requirePermission(actor, "finance", "write");
  const values = readEntry(input, today);
  await withActor(db, actor.id, async (tx) => {
    await assertOpen(tx, values.month.slice(0, 7));
    await assertVariable(tx, values.categoryId);
    await tx.insert(ledgerEntries).values(values);
  });
}

async function findEntry(tx: AnyPgDatabase, id: string) {
  const [entry] = await tx.select().from(ledgerEntries).where(eq(ledgerEntries.id, id));
  if (!entry) throw new ValidationError("Запис не знайдено: можливо, його вже видалено.");
  return entry;
}

/** Виправляє запис. Перенести його можна лише між відкритими місяцями. */
export async function updateExpense(
  db: AnyPgDatabase,
  actor: AppUser,
  id: string,
  input: EntryInput,
  today: string = todayIso(),
): Promise<void> {
  requirePermission(actor, "finance", "write");
  const entryId = parseInput(uuid, id);
  const values = readEntry(input, today);
  await withActor(db, actor.id, async (tx) => {
    const entry = await findEntry(tx, entryId);
    // Місяці блокуємо за зростанням, щоб дві зміни не чекали одна на одну.
    for (const month of [...new Set([entry.month, values.month])].sort()) {
      await assertOpen(tx, month.slice(0, 7));
    }
    if (values.categoryId !== entry.categoryId) await assertVariable(tx, values.categoryId);
    await tx.update(ledgerEntries).set(values).where(eq(ledgerEntries.id, entryId));
  });
}

export async function deleteExpense(db: AnyPgDatabase, actor: AppUser, id: string): Promise<void> {
  requirePermission(actor, "finance", "write");
  const entryId = parseInput(uuid, id);
  await withActor(db, actor.id, async (tx) => {
    const entry = await findEntry(tx, entryId);
    await assertOpen(tx, entry.month.slice(0, 7));
    await tx.delete(ledgerEntries).where(eq(ledgerEntries.id, entryId));
  });
}

// --- Постійні витрати -----------------------------------------------------------------------

export type FixedPlace = {
  locationId: string | null;
  name: string;
  /** Сума, що діє у вибраному місяці; `null`, якщо її ще не вносили. */
  amount: string | null;
  /** Суму вже вносили (хоч би й на інший місяць): зміна потребує причини. */
  hasHistory: boolean;
};

export type FixedChange = {
  id: string;
  /** `YYYY-MM`. */
  month: string;
  place: string;
  previous: string | null;
  amount: string;
  reason: string | null;
  author: string | null;
  createdAt: string;
  /** Місяць ще не закрито: помилкову суму можна видалити. */
  canDelete: boolean;
};

export type FixedItem = {
  category: CategoryView;
  /** Усі міста й «Спільна», зокрема без суми: їх пропонує форма. */
  places: FixedPlace[];
  total: number;
  history: FixedChange[];
};

export type FixedPageData = ExpensesMonth & {
  items: FixedItem[];
  categories: CategoryView[];
  expenses: number;
  incomes: number;
  /** Місяці, з яких можна змінити суму. */
  months: string[];
};

async function loadFixedRows(db: AnyPgDatabase, categoryId?: string) {
  const rows = await db
    .select({
      id: ledgerFixedAmounts.id,
      categoryId: ledgerFixedAmounts.categoryId,
      locationId: ledgerFixedAmounts.locationId,
      validFrom: ledgerFixedAmounts.validFrom,
      amount: ledgerFixedAmounts.amount,
      reason: ledgerFixedAmounts.reason,
      createdAt: ledgerFixedAmounts.createdAt,
      place: locations.name,
      author: profiles.fullName,
    })
    .from(ledgerFixedAmounts)
    .leftJoin(locations, eq(locations.id, ledgerFixedAmounts.locationId))
    .leftJoin(profiles, eq(profiles.id, ledgerFixedAmounts.createdBy))
    .where(categoryId ? eq(ledgerFixedAmounts.categoryId, categoryId) : undefined)
    .orderBy(asc(ledgerFixedAmounts.createdAt), asc(ledgerFixedAmounts.validFrom));
  return rows.map((row) => ({ ...row, kopecks: toKopecks(row.amount) }));
}

/** Останній закритий місяць (`YYYY-MM-01`): зміна постійної суми може діяти лише після нього. */
async function lastClosed(db: AnyPgDatabase): Promise<string | null> {
  const [row] = await db
    .select({ month: financeMonths.month })
    .from(financeMonths)
    .orderBy(desc(financeMonths.month))
    .limit(1);
  return row?.month ?? null;
}

export async function getFixedPage(
  db: AnyPgDatabase,
  actor: AppUser,
  query: MonthQuery = {},
): Promise<FixedPageData> {
  requirePermission(actor, "finance", "read");
  const base = await resolveMonth(db, query);
  const day = firstDay(base.month);
  const [rows, cities, categories, closed] = await Promise.all([
    loadFixedRows(db),
    activeLocations(db),
    loadCategories(db),
    lastClosed(db),
  ]);
  const places = [...cities, { id: null, name: COMMON_NAME }];
  const items = categories.flatMap((category): FixedItem[] => {
    const own = rows.filter((row) => row.categoryId === category.id);
    const total = fixedAmountsOn(own, day).reduce((sum, row) => sum + row.kopecks, 0);
    // Змінену на змінну чи вимкнену статтю видно лише в місяцях, де вона ще мала суму.
    if ((!category.isFixed || !category.isActive) && total === 0) return [];
    return [
      {
        category,
        total,
        places: places.map((place) => {
          const row = fixedRowOn(own, { categoryId: category.id, locationId: place.id }, day);
          return {
            locationId: place.id,
            name: place.name,
            amount: row ? kopecksToUah(row.kopecks) : null,
            hasHistory: own.some((item) => item.locationId === place.id),
          };
        }),
        history: fixedHistory(own).map((row) => ({
          id: row.id,
          month: row.validFrom.slice(0, 7),
          place: row.locationId === null ? COMMON_NAME : (row.place ?? "—"),
          previous: row.previousKopecks === null ? null : kopecksToUah(row.previousKopecks),
          amount: kopecksToUah(row.kopecks),
          reason: row.reason,
          author: row.author,
          createdAt: row.createdAt.toISOString(),
          canDelete: closed === null || row.validFrom > closed,
        })),
      },
    ];
  });
  const sum = (kind: CategoryKind) =>
    items.filter((item) => item.category.kind === kind).reduce((acc, item) => acc + item.total, 0);
  const months: string[] = [];
  for (let by = MONTHS_AHEAD; by >= -MONTHS_BACK; by -= 1) {
    const month = shiftMonth(base.currentMonth, by);
    if (closed === null || firstDay(month) > closed) months.push(month);
  }
  return {
    ...base,
    items,
    categories,
    expenses: sum("expense"),
    incomes: sum("income"),
    months,
  };
}

const fixedSchema = z.object({
  categoryId: z.uuid("Оберіть статтю."),
  month: monthField,
  reason: note,
  /** Лише змінені суми; порожня прибирає витрату з цього міста. */
  changes: z.array(z.object({ locationId: uuid.nullable(), amount: z.string() })),
});

/** Місяць відкритий, і пізніших закритих немає: інакше зміна розійшлась би із зафіксованими цифрами. */
async function assertFixedOpen(tx: AnyPgDatabase, month: string) {
  await assertOpen(tx, month);
  const closed = await lastClosed(tx);
  if (closed !== null && closed > firstDay(month)) {
    throw new ValidationError(
      `${monthTitle(closed.slice(0, 7))} закрито: оберіть пізніший місяць або відкрийте його.`,
    );
  }
}

/**
 * Нові постійні суми статті з вибраного місяця, одразу для кількох міст (D397). Попередні місяці не
 * змінюються. Для першої суми міста причина не потрібна, для кожної наступної обов'язкова.
 */
export async function setFixedAmounts(
  db: AnyPgDatabase,
  actor: AppUser,
  input: z.input<typeof fixedSchema>,
  today: string = todayIso(),
): Promise<void> {
  requirePermission(actor, "finance", "write");
  const data = parseInput(fixedSchema, input);
  if (data.changes.length === 0) throw new ValidationError("Змініть хоча б одну суму.");
  const changes = data.changes.map((change) => ({
    locationId: change.locationId,
    amount: (change.amount.trim() === ""
      ? 0
      : parseAmount(change.amount, "Сума має бути числом від нуля.")
    ).toFixed(2),
  }));
  if (data.month > shiftMonth(today.slice(0, 7), MONTHS_AHEAD)) {
    throw new ValidationError(`Змінити суму можна не далі ніж на ${MONTHS_AHEAD} місяці вперед.`);
  }
  await withActor(db, actor.id, async (tx) => {
    await assertFixedOpen(tx, data.month);
    const [category] = await tx
      .select()
      .from(ledgerCategories)
      .where(eq(ledgerCategories.id, data.categoryId))
      .for("update");
    if (!category) throw new ValidationError("Статтю не знайдено.");
    if (!category.repeatsMonthly) {
      throw new ValidationError(`«${category.name}» змінна: внесіть запис із датою.`);
    }
    if (!category.isActive) throw new ValidationError(`Статтю «${category.name}» вимкнено.`);
    const rows = await loadFixedRows(tx, category.id);
    const values = changes.map(({ locationId, amount }) => {
      const hasHistory = rows.some((row) => row.locationId === locationId);
      if (hasHistory && data.reason === "") throw new ValidationError("Вкажіть причину зміни.");
      const current = fixedRowOn(
        rows,
        { categoryId: category.id, locationId },
        firstDay(data.month),
      );
      if ((current?.kopecks ?? 0) === toKopecks(amount)) {
        throw new ValidationError("Ця сума вже діє в цьому місяці.");
      }
      return {
        categoryId: category.id,
        locationId,
        validFrom: firstDay(data.month),
        amount,
        reason: data.reason || null,
      };
    });
    await tx.insert(ledgerFixedAmounts).values(values);
  });
}

/**
 * Видаляє помилково внесену суму (D397): далі діє та, що була до неї. Сум закритих місяців не
 * чіпаємо; саме видалення лишається в «Журналі змін».
 */
export async function deleteFixedAmount(
  db: AnyPgDatabase,
  actor: AppUser,
  id: string,
): Promise<void> {
  requirePermission(actor, "finance", "write");
  const rowId = parseInput(uuid, id);
  await withActor(db, actor.id, async (tx) => {
    const [row] = await tx
      .select()
      .from(ledgerFixedAmounts)
      .where(eq(ledgerFixedAmounts.id, rowId));
    if (!row) throw new ValidationError("Суму не знайдено: можливо, її вже видалено.");
    await assertFixedOpen(tx, row.validFrom.slice(0, 7));
    await tx.delete(ledgerFixedAmounts).where(eq(ledgerFixedAmounts.id, rowId));
  });
}

// --- Статті ---------------------------------------------------------------------------------

const categoryName = z
  .string()
  .trim()
  .min(1, "Вкажіть назву статті.")
  .max(80, "Назва надто довга.");

const categorySchema = z.object({
  name: categoryName,
  kind: z.enum(["expense", "income"], "Оберіть: витрата чи дохід."),
  isFixed: z.boolean(),
});

async function assertNewName(db: AnyPgDatabase, name: string, ownId?: string) {
  const rows = await db
    .select({ id: ledgerCategories.id, name: ledgerCategories.name })
    .from(ledgerCategories);
  const wanted = name.toLocaleLowerCase("uk");
  if (rows.some((row) => row.id !== ownId && row.name.toLocaleLowerCase("uk") === wanted)) {
    throw new ValidationError("Стаття з такою назвою вже є.");
  }
}

export async function addCategory(
  db: AnyPgDatabase,
  actor: AppUser,
  input: z.input<typeof categorySchema>,
): Promise<void> {
  requirePermission(actor, "finance", "write");
  const { isFixed, ...data } = parseInput(categorySchema, input);
  await assertNewName(db, data.name);
  await withActor(db, actor.id, async (tx) => {
    await tx.insert(ledgerCategories).values({ ...data, repeatsMonthly: isFixed });
  });
}

const categoryPatchSchema = z.object({
  id: uuid,
  name: categoryName,
  isFixed: z.boolean(),
  isActive: z.boolean(),
});

/**
 * Перейменовує статтю (D397), переносить між постійними й змінними або вимикає. Нову назву видно в
 * усіх відкритих місяцях, у закритих лишається зафіксована. Вид не міняємо. Постійна сума, що
 * перестала бути потрібною, зупиняється з поточного місяця: минулі місяці лишаються як були.
 */
export async function updateCategory(
  db: AnyPgDatabase,
  actor: AppUser,
  input: z.input<typeof categoryPatchSchema>,
  today: string = todayIso(),
): Promise<void> {
  requirePermission(actor, "finance", "write");
  const { id, name, isFixed, isActive } = parseInput(categoryPatchSchema, input);
  await assertNewName(db, name, id);
  await withActor(db, actor.id, async (tx) => {
    const updated = await tx
      .update(ledgerCategories)
      .set({ name, repeatsMonthly: isFixed, isActive })
      .where(eq(ledgerCategories.id, id))
      .returning({ id: ledgerCategories.id });
    if (updated.length === 0) throw new ValidationError("Статтю не знайдено.");
    if (isFixed && isActive) return;

    const start = firstDay(today.slice(0, 7));
    const rows = await loadFixedRows(tx, id);
    const later = await tx
      .selectDistinct({ validFrom: ledgerFixedAmounts.validFrom })
      .from(ledgerFixedAmounts)
      .where(and(eq(ledgerFixedAmounts.categoryId, id), gte(ledgerFixedAmounts.validFrom, start)));
    const days = [...new Set([start, ...later.map((row) => row.validFrom)])].sort();
    const stops = days.flatMap((day) =>
      fixedAmountsOn(rows, day).map((row) => ({
        categoryId: id,
        locationId: row.locationId,
        validFrom: day,
        amount: "0.00",
        reason: isActive ? "Статтю переведено у змінні" : "Статтю вимкнено",
      })),
    );
    if (stops.length > 0) await tx.insert(ledgerFixedAmounts).values(stops);
  });
}

/** Видаляє статтю, за якою ще нічого не вносили (D397). Стаття з історією лише вимикається. */
export async function deleteCategory(db: AnyPgDatabase, actor: AppUser, id: string): Promise<void> {
  requirePermission(actor, "finance", "write");
  const categoryId = parseInput(uuid, id);
  await withActor(db, actor.id, async (tx) => {
    // Блокуємо статтю, щоб між перевіркою й видаленням за нею не внесли суму.
    const [category] = await tx
      .select({ name: ledgerCategories.name })
      .from(ledgerCategories)
      .where(eq(ledgerCategories.id, categoryId))
      .for("update");
    if (!category) throw new ValidationError("Статтю не знайдено: можливо, її вже видалено.");
    const [entry] = await tx
      .select({ id: ledgerEntries.id })
      .from(ledgerEntries)
      .where(eq(ledgerEntries.categoryId, categoryId))
      .limit(1);
    const [amount] = await tx
      .select({ id: ledgerFixedAmounts.id })
      .from(ledgerFixedAmounts)
      .where(eq(ledgerFixedAmounts.categoryId, categoryId))
      .limit(1);
    if (entry || amount) {
      throw new ValidationError(
        `За статтею «${category.name}» вже є суми: видаліть їх або вимкніть статтю.`,
      );
    }
    await tx.delete(ledgerCategories).where(eq(ledgerCategories.id, categoryId));
  });
}
