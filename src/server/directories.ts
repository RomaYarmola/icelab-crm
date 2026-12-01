import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { withActor } from "@/db/actor";
import { boxTypes, clientApplications, clientStatuses, iceTypes, orderSources } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { parseInput, ValidationError } from "./errors";
import { type AppUser, requirePermission } from "./guards";

/**
 * Довідники власника (ТЗ 2.2, 4.1, 6.12; D247): типи льоду, типи тари, джерела замовлень, статуси й
 * застосування клієнтів. Власник додає, перейменовує, приховує й переставляє значення. **Видалення
 * немає**: старі замовлення й клієнти зберігають своє значення, приховане лише зникає з вибору.
 * Значення, на які спирається код (статус «Активний», джерела бота й сайту, «Бокс клієнта»), можна
 * перейменувати, але не приховати. Код нового значення створює система.
 */

export const DIRECTORY_KINDS = [
  "ice_types",
  "box_types",
  "order_sources",
  "client_statuses",
  "client_applications",
] as const;
export type DirectoryKind = (typeof DIRECTORY_KINDS)[number];

export const DIRECTORY_LABELS: Record<DirectoryKind, string> = {
  ice_types: "Типи льоду",
  box_types: "Типи тари",
  order_sources: "Джерела замовлень",
  client_statuses: "Статуси клієнтів",
  client_applications: "Застосування клієнтів",
};

/** Префікс коду нового значення (код бачить лише бот і експорт). */
const CODE_PREFIX: Record<DirectoryKind, string> = {
  ice_types: "ice",
  box_types: "box",
  order_sources: "src",
  client_statuses: "status",
  client_applications: "app",
};

/** Службові коди: їх читає код застосунку, тож приховати не можна (D247). */
const SERVICE_CODES: Partial<Record<DirectoryKind, readonly string[]>> = {
  order_sources: ["telegram", "site"],
  client_statuses: ["active"],
};

// Усі п'ять таблиць мають однакові поля id, code, name, is_active, sort. Для спільних запитів
// беремо тип однієї з них: Drizzle не вміє об'єднання таблиць у select.
type SharedTable = typeof iceTypes;
const TABLES: Record<DirectoryKind, SharedTable> = {
  ice_types: iceTypes,
  box_types: boxTypes as unknown as SharedTable,
  order_sources: orderSources as unknown as SharedTable,
  client_statuses: clientStatuses as unknown as SharedTable,
  client_applications: clientApplications as unknown as SharedTable,
};

export type DirectoryItem = {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  /** Службове значення: перейменувати можна, приховати ні. */
  isService: boolean;
  /** Лише для тари: вид, місткість і об'єм (для довідки в списку). */
  box?: { kind: "ice" | "dewar"; capacityKg: string | null; volumeL: number | null };
};

export type Directory = { kind: DirectoryKind; label: string; items: DirectoryItem[] };

const kindSchema = z.enum(DIRECTORY_KINDS, "Невідомий довідник.");
const idSchema = z.uuid("Некоректний ідентифікатор.");
const nameSchema = z
  .string()
  .trim()
  .min(1, "Вкажіть назву.")
  .max(60, "Назва надто довга: до 60 символів.");

async function loadRows(db: AnyPgDatabase, kind: DirectoryKind) {
  if (kind === "box_types") {
    const rows = await db.select().from(boxTypes).orderBy(asc(boxTypes.sort), asc(boxTypes.name));
    return rows.map((row) => ({
      id: row.id,
      code: row.code,
      name: row.name,
      isActive: row.isActive,
      sort: row.sort,
      isService: row.isClientOwned,
      box: {
        kind: row.kind === "dewar" ? ("dewar" as const) : ("ice" as const),
        capacityKg: row.capacityKg,
        volumeL: row.volumeL,
      },
    }));
  }
  const table = TABLES[kind];
  const rows = await db
    .select({
      id: table.id,
      code: table.code,
      name: table.name,
      isActive: table.isActive,
      sort: table.sort,
    })
    .from(table)
    .orderBy(asc(table.sort), asc(table.name));
  const service = SERVICE_CODES[kind] ?? [];
  return rows.map((row) => ({ ...row, isService: service.includes(row.code) }));
}

/** Усі п'ять довідників для екрана власника, у порядку списків вибору. */
export async function listDirectories(db: AnyPgDatabase, actor: AppUser): Promise<Directory[]> {
  requirePermission(actor, "reference_data", "write");
  return Promise.all(
    DIRECTORY_KINDS.map(async (kind) => ({
      kind,
      label: DIRECTORY_LABELS[kind],
      items: (await loadRows(db, kind)).map((row) => {
        const { sort, ...item } = row;
        void sort;
        return item;
      }),
    })),
  );
}

function assertUniqueName(
  rows: { id: string; name: string }[],
  name: string,
  exceptId: string | null,
) {
  const key = name.toLocaleLowerCase("uk");
  if (rows.some((row) => row.id !== exceptId && row.name.toLocaleLowerCase("uk") === key)) {
    throw new ValidationError(`Значення «${name}» уже є в цьому довіднику.`);
  }
}

function findRow<T extends { id: string }>(rows: T[], id: string): T {
  const row = rows.find((item) => item.id === id);
  if (!row) throw new ValidationError("Значення не знайдено.");
  return row;
}

const boxSchema = z.object({
  kind: z.enum(["ice", "dewar"], "Оберіть вид тари.").default("ice"),
  capacityKg: z.coerce
    .number("Місткість це число кілограмів.")
    .positive("Місткість має бути більшою за нуль.")
    .max(1000, "Забагато: перевірте місткість.")
    .nullable()
    .default(null),
  volumeL: z.coerce
    .number("Об'єм це ціле число літрів.")
    .int("Об'єм це ціле число літрів.")
    .positive("Об'єм має бути більшим за нуль.")
    .max(10_000, "Забагато: перевірте об'єм.")
    .nullable()
    .default(null),
});

export type AddDirectoryInput = {
  name: string;
  /** Лише для тари. Порожні значення означають «не вказано». */
  box?: { kind?: string; capacityKg?: string | number | null; volumeL?: string | number | null };
};

/** Нове значення в кінці списку; код створює система. */
export async function addDirectoryItem(
  db: AnyPgDatabase,
  actor: AppUser,
  kindInput: string,
  input: AddDirectoryInput,
): Promise<{ id: string }> {
  requirePermission(actor, "reference_data", "write");
  const kind = parseInput(kindSchema, kindInput);
  const name = parseInput(nameSchema, input.name);
  const rows = await loadRows(db, kind);
  assertUniqueName(rows, name, null);

  const values = {
    code: `${CODE_PREFIX[kind]}-${randomUUID().slice(0, 8)}`,
    name,
    sort: Math.max(-1, ...rows.map((row) => row.sort)) + 1,
  };
  return withActor(db, actor.id, async (tx) => {
    if (kind === "box_types") {
      const box = parseInput(boxSchema, {
        kind: input.box?.kind || undefined,
        capacityKg: emptyToNull(input.box?.capacityKg),
        volumeL: emptyToNull(input.box?.volumeL),
      });
      const [row] = await tx
        .insert(boxTypes)
        .values({
          ...values,
          kind: box.kind,
          capacityKg: box.capacityKg === null ? null : box.capacityKg.toFixed(3),
          volumeL: box.volumeL,
        })
        .returning({ id: boxTypes.id });
      return row!;
    }
    const table = TABLES[kind];
    const [row] = await tx.insert(table).values(values).returning({ id: table.id });
    return row!;
  });
}

function emptyToNull(value: string | number | null | undefined) {
  if (value === undefined || value === null) return null;
  const text = String(value).trim().replace(",", ".");
  return text === "" ? null : text;
}

/** Нова назва; код і всі посилання лишаються, тож старі замовлення показують нову назву. */
export async function renameDirectoryItem(
  db: AnyPgDatabase,
  actor: AppUser,
  kindInput: string,
  idInput: string,
  nameInput: string,
): Promise<void> {
  requirePermission(actor, "reference_data", "write");
  const kind = parseInput(kindSchema, kindInput);
  const id = parseInput(idSchema, idInput);
  const name = parseInput(nameSchema, nameInput);
  const rows = await loadRows(db, kind);
  findRow(rows, id);
  assertUniqueName(rows, name, id);
  const table = TABLES[kind];
  await withActor(db, actor.id, (tx) =>
    tx.update(table).set({ name, updatedAt: new Date() }).where(eq(table.id, id)),
  );
}

/** Приховати чи показати знову. Службові значення й останнє видиме приховати не можна. */
export async function setDirectoryItemHidden(
  db: AnyPgDatabase,
  actor: AppUser,
  kindInput: string,
  idInput: string,
  hidden: boolean,
): Promise<void> {
  requirePermission(actor, "reference_data", "write");
  const kind = parseInput(kindSchema, kindInput);
  const id = parseInput(idSchema, idInput);
  const rows = await loadRows(db, kind);
  const row = findRow(rows, id);
  if (hidden) {
    if (row.isService) {
      throw new ValidationError(
        `«${row.name}» потрібне системі: його можна перейменувати, але не приховати.`,
      );
    }
    if (rows.filter((item) => item.isActive && item.id !== id).length === 0) {
      throw new ValidationError("Хоча б одне значення має лишатися у виборі.");
    }
  }
  const table = TABLES[kind];
  await withActor(db, actor.id, (tx) =>
    tx.update(table).set({ isActive: !hidden, updatedAt: new Date() }).where(eq(table.id, id)),
  );
}

/** Пересунути на одне місце вгору чи вниз; порядок перенумеровується підряд. */
export async function moveDirectoryItem(
  db: AnyPgDatabase,
  actor: AppUser,
  kindInput: string,
  idInput: string,
  direction: "up" | "down",
): Promise<void> {
  requirePermission(actor, "reference_data", "write");
  const kind = parseInput(kindSchema, kindInput);
  const id = parseInput(idSchema, idInput);
  const rows = await loadRows(db, kind);
  const from = rows.findIndex((row) => row.id === id);
  if (from === -1) throw new ValidationError("Значення не знайдено.");
  const to = direction === "up" ? from - 1 : from + 1;
  if (to < 0 || to >= rows.length) return;
  const order = [...rows];
  [order[from], order[to]] = [order[to]!, order[from]!];

  const table = TABLES[kind];
  await withActor(db, actor.id, async (tx) => {
    for (const [sort, row] of order.entries()) {
      if (row.sort !== sort) {
        await tx.update(table).set({ sort }).where(eq(table.id, row.id));
      }
    }
  });
}
