import { and, asc, eq, gte, inArray, isNull, lte, notInArray, sql } from "drizzle-orm";
import { z } from "zod";
import { withActor } from "@/db/actor";
import {
  clients,
  commissionRates,
  financeMonths,
  fxRates,
  ledgerCategories,
  ledgerEntries,
  ledgerFixedAmounts,
  locations,
  orderItems,
  orders,
  profiles,
} from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { kopecksToUah, toKopecks } from "@/server/cash-rules";
import { parseInput, ValidationError } from "@/server/errors";
import { type AppUser, requirePermission } from "@/server/guards";
import { addDays, todayIso } from "@/utils/isoDate";
import { parseDecimal } from "@/utils/orderMath";
import { loadCo2Ledger } from "./co2";
import { fixedAmountsOn } from "./expense-rules";
import { buildReport, type ColumnInput, type MonthReport } from "./month-rules";
import { revenueItemKind } from "../deposit-revenue";

/**
 * Місяць фінрезультату (B15, фаза Б3): комісійні менеджерів, курс долара, підсумки й закриття
 * місяця. Витрати вносяться в `expenses.ts` (D373). Бачить і змінює лише власник.
 */

const uuid = z.uuid("Некоректний ідентифікатор.");
const MAX_AMOUNT = 99_000_000;
const COMMON_NAME = "Спільні";

export const monthField = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Оберіть місяць.");

export const parseAmount = (value: string | number, message: string) => {
  const number = typeof value === "number" ? value : parseDecimal(value);
  if (!Number.isFinite(number) || number < 0) throw new ValidationError(message);
  if (number > MAX_AMOUNT) throw new ValidationError("Надто велика сума: перевірте число.");
  return number;
};

export const firstDay = (month: string) => `${month}-01`;

function lastDay(month: string): string {
  const [year, number] = month.split("-").map(Number) as [number, number];
  const next =
    number === 12 ? `${year + 1}-01-01` : `${year}-${String(number + 1).padStart(2, "0")}-01`;
  return addDays(next, -1);
}

/** Не дає змінювати місяць і закривати його одночасно та відхиляє зміни в закритому. */
export async function assertOpen(tx: AnyPgDatabase, month: string) {
  await lockMonth(tx, month);
  const [closed] = await tx
    .select({ id: financeMonths.id })
    .from(financeMonths)
    .where(eq(financeMonths.month, firstDay(month)));
  if (closed) throw new ValidationError("Місяць закрито: спершу відкрийте його.");
}

async function lockMonth(tx: AnyPgDatabase, month: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`finance_month:${month}`}))`);
}

const monthOrders = (month: string) =>
  and(
    isNull(orders.deletedAt),
    notInArray(orders.status, ["draft", "cancelled"]),
    gte(orders.orderDate, firstDay(month)),
    lte(orders.orderDate, lastDay(month)),
  );

export const activeLocations = (db: AnyPgDatabase) =>
  db
    .select({ id: locations.id, name: locations.name })
    .from(locations)
    .where(eq(locations.isActive, true))
    .orderBy(asc(locations.name));

/** Ставка кожної людини, що діє в місяці (остання з тих, що почались не пізніше). */
async function ratesFor(db: AnyPgDatabase, month: string) {
  const rows = await db
    .select()
    .from(commissionRates)
    .where(lte(commissionRates.validFrom, firstDay(month)))
    .orderBy(asc(commissionRates.validFrom));
  return new Map(rows.map((row) => [row.profileId, toKopecks(row.ratePerKg)]));
}

/** Рахує місяць із поточних даних бази. Без перевірки прав. */
async function computeReport(
  db: AnyPgDatabase,
  month: string,
  today: string,
): Promise<MonthReport> {
  const cities = await activeLocations(db);
  const where = monthOrders(month);
  const [revenueRows, kgRows, entryRows, fixedRows, rateRow, rates] = await Promise.all([
    db
      .select({
        locationId: orders.locationId,
        kind: revenueItemKind,
        amount: sql<string>`sum(${orderItems.amount})`,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(where)
      .groupBy(orders.locationId, revenueItemKind),
    db
      .select({
        locationId: orders.locationId,
        profileId: profiles.id,
        name: profiles.fullName,
        kg: sql<string>`sum(${orders.kgSold})`,
      })
      .from(orders)
      .innerJoin(clients, eq(clients.id, orders.clientId))
      .innerJoin(profiles, eq(profiles.id, clients.managerId))
      .where(where)
      .groupBy(orders.locationId, profiles.id, profiles.fullName)
      .orderBy(asc(profiles.fullName)),
    db
      .select({
        locationId: ledgerEntries.locationId,
        amount: sql<string>`sum(${ledgerEntries.amount})`,
        label: ledgerCategories.name,
        kind: ledgerCategories.kind,
      })
      .from(ledgerEntries)
      .innerJoin(ledgerCategories, eq(ledgerCategories.id, ledgerEntries.categoryId))
      .where(eq(ledgerEntries.month, firstDay(month)))
      .groupBy(ledgerEntries.locationId, ledgerCategories.id)
      .orderBy(asc(ledgerCategories.sort), asc(ledgerCategories.name)),
    db
      .select({
        categoryId: ledgerFixedAmounts.categoryId,
        locationId: ledgerFixedAmounts.locationId,
        validFrom: ledgerFixedAmounts.validFrom,
        amount: ledgerFixedAmounts.amount,
        label: ledgerCategories.name,
        kind: ledgerCategories.kind,
      })
      .from(ledgerFixedAmounts)
      .innerJoin(ledgerCategories, eq(ledgerCategories.id, ledgerFixedAmounts.categoryId))
      .where(lte(ledgerFixedAmounts.validFrom, firstDay(month)))
      .orderBy(
        asc(ledgerCategories.sort),
        asc(ledgerCategories.name),
        asc(ledgerFixedAmounts.createdAt),
      ),
    db
      .select()
      .from(fxRates)
      .where(eq(fxRates.month, firstDay(month))),
    ratesFor(db, month),
  ]);

  const end = lastDay(month);
  // Постійні суми діють щомісяця, доки їх не змінять; змінні складаються із записів місяця (D373).
  const fixed = fixedAmountsOn(
    fixedRows.map((row) => ({ ...row, kopecks: toKopecks(row.amount) })),
    firstDay(month),
  ).map((row) => ({ ...row, isFixed: true }));
  const variable = entryRows.map((row) => ({
    ...row,
    kopecks: toKopecks(row.amount),
    isFixed: false,
  }));
  const pick = (locationId: string | null, kind: string) =>
    [...fixed, ...variable].filter((row) => row.locationId === locationId && row.kind === kind);
  const incomeLines = (locationId: string | null) =>
    pick(locationId, "income").map(({ label, kopecks }) => ({ label, kopecks }));
  const expenseLines = (locationId: string | null) =>
    pick(locationId, "expense").map(({ label, kopecks, isFixed }) => ({ label, kopecks, isFixed }));
  const revenueOf = (locationId: string, kind: string) =>
    toKopecks(
      revenueRows.find((row) => row.locationId === locationId && row.kind === kind)?.amount ?? 0,
    );

  const columns: ColumnInput[] = [];
  for (const city of cities) {
    // Дохід і кілограми беруться за весь місяць, тож і CO2 рахуємо до його кінця, разом із
    // замовленнями на наступні дні (D449). Нестача лише до сьогодні: приходи ще будуть.
    const monthOn = async (asOf: string) =>
      (await loadCo2Ledger(db, city.id, asOf)).months.find((item) => item.month === month);
    const co2 = await monthOn(end);
    const soFar = today < end ? await monthOn(today) : co2;
    columns.push({
      locationId: city.id,
      name: city.name,
      revenue: {
        ice: revenueOf(city.id, "ice"),
        delivery: revenueOf(city.id, "delivery"),
        boxes: revenueOf(city.id, "box_sale"),
        other: revenueOf(city.id, "other"),
      },
      otherIncome: incomeLines(city.id),
      co2: {
        orders: co2?.orders.costKopecks ?? 0,
        writeoffs: co2?.writeoffs.costKopecks ?? 0,
        shortageGrams: soFar?.shortageGrams ?? 0,
      },
      expenses: expenseLines(city.id),
      commissions: kgRows
        .filter((row) => row.locationId === city.id)
        // Людей без ставки показуємо лише коли вони менеджери з кілограмами: щоб ставку не забули.
        .map((row) => ({
          profileId: row.profileId,
          name: row.name,
          grams: Math.round(Number(row.kg) * 1000),
          rateKopecks: rates.get(row.profileId) ?? null,
        }))
        .filter((row) => row.grams > 0),
    });
  }
  columns.push({
    locationId: null,
    name: COMMON_NAME,
    revenue: { ice: 0, delivery: 0, boxes: 0, other: 0 },
    otherIncome: incomeLines(null),
    co2: { orders: 0, writeoffs: 0, shortageGrams: 0 },
    expenses: expenseLines(null),
    commissions: [],
  });
  return buildReport({
    month,
    columns,
    usdRate: rateRow[0] ? Number(rateRow[0].usdRate) : null,
  });
}

export type MonthReportData = {
  month: string;
  currentMonth: string;
  closedAt: string | null;
  /** Для закритого місяця зафіксовані цифри, інакше пораховані зараз. */
  report: MonthReport;
};

/** Звіт за місяць (Б4). Майбутній чи некоректний місяць замінюється поточним. */
export async function getMonthReport(
  db: AnyPgDatabase,
  actor: AppUser,
  query: { month?: string; today?: string } = {},
): Promise<MonthReportData> {
  requirePermission(actor, "finance", "read");
  const today = query.today ?? todayIso();
  const currentMonth = today.slice(0, 7);
  const parsed = monthField.safeParse(query.month);
  const month = parsed.success && parsed.data <= currentMonth ? parsed.data : currentMonth;
  const [closed] = await db
    .select()
    .from(financeMonths)
    .where(eq(financeMonths.month, firstDay(month)));
  return {
    month,
    currentMonth,
    closedAt: closed?.closedAt.toISOString() ?? null,
    report: closed ? (closed.snapshot as MonthReport) : await computeReport(db, month, today),
  };
}

export type MonthPageData = MonthReportData & {
  managers: { profileId: string; name: string; rate: string | null }[];
};

export async function getMonthPage(
  db: AnyPgDatabase,
  actor: AppUser,
  query: { month?: string; today?: string } = {},
): Promise<MonthPageData> {
  const base = await getMonthReport(db, actor, query);
  const { month } = base;

  const [people, rates] = await Promise.all([
    db
      .select({ id: profiles.id, name: profiles.fullName })
      .from(profiles)
      .where(and(eq(profiles.isActive, true), inArray(profiles.role, ["manager", "owner"])))
      .orderBy(asc(profiles.fullName)),
    ratesFor(db, month),
  ]);

  return {
    ...base,
    managers: people.map((person) => {
      const rate = rates.get(person.id);
      return {
        profileId: person.id,
        name: person.name,
        rate: rate === undefined ? null : kopecksToUah(rate),
      };
    }),
  };
}

/** Ставка комісійних людини з вибраного місяця; повторний запис на той самий місяць замінює її. */
export async function setCommissionRate(
  db: AnyPgDatabase,
  actor: AppUser,
  input: { profileId: string; month: string; ratePerKg: string | number },
): Promise<void> {
  requirePermission(actor, "finance", "write");
  const profileId = parseInput(uuid, input.profileId);
  const month = parseInput(monthField, input.month);
  if (String(input.ratePerKg).trim() === "") throw new ValidationError("Вкажіть ставку за кг.");
  const ratePerKg = parseAmount(input.ratePerKg, "Ставка має бути числом від нуля.").toFixed(2);
  await withActor(db, actor.id, async (tx) => {
    await assertOpen(tx, month);
    await tx
      .insert(commissionRates)
      .values({ profileId, validFrom: firstDay(month), ratePerKg })
      .onConflictDoUpdate({
        target: [commissionRates.profileId, commissionRates.validFrom],
        set: { ratePerKg },
      });
  });
}

export async function setUsdRate(
  db: AnyPgDatabase,
  actor: AppUser,
  input: { month: string; usdRate: string | number },
): Promise<void> {
  requirePermission(actor, "finance", "write");
  const month = parseInput(monthField, input.month);
  const value = parseAmount(input.usdRate, "Вкажіть курс долара, більше нуля.");
  if (!(value > 0)) throw new ValidationError("Вкажіть курс долара, більше нуля.");
  const usdRate = value.toFixed(4);
  await withActor(db, actor.id, async (tx) => {
    await assertOpen(tx, month);
    await tx
      .insert(fxRates)
      .values({ month: firstDay(month), usdRate })
      .onConflictDoUpdate({ target: fxRates.month, set: { usdRate } });
  });
}

/**
 * Закриває місяць (D234): фіксує пораховані цифри. Лише завершений місяць, із курсом долара.
 */
export async function closeMonth(
  db: AnyPgDatabase,
  actor: AppUser,
  input: { month: string },
  today: string = todayIso(),
): Promise<void> {
  requirePermission(actor, "finance", "write");
  const month = parseInput(monthField, input.month);
  if (month >= today.slice(0, 7)) {
    throw new ValidationError("Місяць ще не завершився: закрити його можна з наступного.");
  }
  await withActor(db, actor.id, async (tx) => {
    await assertOpen(tx, month);
    const report = await computeReport(tx, month, today);
    if (report.usdRate === null) throw new ValidationError("Спершу внесіть курс долара.");
    await tx.insert(financeMonths).values({ month: firstDay(month), snapshot: report });
  });
}

/** Відкриває закритий місяць, щоб виправити помилку: зафіксовані цифри лишаються в журналі змін. */
export async function reopenMonth(
  db: AnyPgDatabase,
  actor: AppUser,
  input: { month: string },
): Promise<void> {
  requirePermission(actor, "finance", "write");
  const month = parseInput(monthField, input.month);
  await withActor(db, actor.id, async (tx) => {
    await lockMonth(tx, month);
    const deleted = await tx
      .delete(financeMonths)
      .where(eq(financeMonths.month, firstDay(month)))
      .returning({ id: financeMonths.id });
    if (deleted.length === 0) throw new ValidationError("Місяць не закрито.");
  });
}
