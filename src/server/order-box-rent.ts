import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { boxTypes, clients, orderItems } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { parseDecimal } from "@/utils/orderMath";
import { ValidationError } from "./errors";
import { resolveBoxPrice } from "./product-prices";

/**
 * Оренда боксів у замовленні: позиції «Інше» з типом тари й без товару (D268), по одній на вид бокса
 * (кількість × ціна оренди за відправку). Їх створює форма замовлення, коли наш бокс у тарі
 * позначено «в оренду», і заявка з сайту (D363). Ціна: своя ціна оренди клієнта, інакше прайс оренди
 * за видом бокса на дату замовлення. Загальну суму можна виправити: тоді її поділено між видами.
 */

const MAX_RENT = 1_000_000;
export const RENT_TITLE = "Оренда бокса";

/**
 * Сума, вписана вручну, на кілька видів боксів (D444): рядок на кожен вид, щоб форма й копії замовлення
 * пам'ятали всі. Ділимо пропорційно звичайній ціні (без неї порівну), копійки округлення в останньому.
 */
function splitTotal<T extends { qty: number; price: string }>(
  lines: T[],
  total: string,
): (T & { qty: number })[] {
  const kopecks = Math.round(Number(total) * 100);
  const usual = lines.map((line) => line.qty * Number(line.price));
  const isPriced = usual.every((value) => value > 0);
  const weights = isPriced ? usual : lines.map(() => 1);
  const sum = weights.reduce((acc, value) => acc + value, 0);
  let left = kopecks;
  return lines.map((line, index) => {
    const share = index === lines.length - 1 ? left : Math.floor((kopecks * weights[index]!) / sum);
    left -= share;
    return { ...line, qty: 1, price: (share / 100).toFixed(2) };
  });
}

/** Порожнє чи нуль: оренду прибираємо (`null`); інакше сума з копійками. */
export function parseRentPrice(input: string | number | null | undefined): string | null {
  if (input === null || input === undefined || String(input).trim() === "") return null;
  const value = typeof input === "number" ? input : parseDecimal(input);
  if (!Number.isFinite(value)) throw new ValidationError("Сума оренди має бути числом.");
  if (value < 0) throw new ValidationError("Сума оренди не може бути від'ємною.");
  if (value > MAX_RENT) throw new ValidationError("Надто велика сума оренди: перевірте число.");
  const price = value.toFixed(2);
  return price === "0.00" ? null : price;
}

/**
 * Задає суму оренди (в межах транзакції збереження). Та сама сума нічого не переписує; інша ділиться
 * між видами боксів, що вже є в замовленні.
 */
export async function saveBoxRent(
  tx: AnyPgDatabase,
  orderId: string,
  price: string | null,
): Promise<void> {
  const where = and(
    eq(orderItems.orderId, orderId),
    eq(orderItems.kind, "other"),
    isNull(orderItems.productId),
    isNotNull(orderItems.boxTypeId),
  );
  const current = await tx
    .select({
      title: orderItems.title,
      qty: orderItems.qty,
      unit: orderItems.unit,
      price: orderItems.price,
      boxTypeId: orderItems.boxTypeId,
    })
    .from(orderItems)
    .where(where);
  const first = current[0];
  if (!first) return;
  const sum = current.reduce(
    (total, row) => total + parseDecimal(row.qty) * parseDecimal(row.price),
    0,
  );
  if (price !== null && Math.abs(sum - Number(price)) < 0.005) return;
  await tx.delete(orderItems).where(where);
  if (price === null) return;
  const rows = splitTotal(
    current.map((row) => ({ ...row, qty: parseDecimal(row.qty) })),
    price,
  );
  await tx
    .insert(orderItems)
    .values(rows.map((row) => ({ ...row, orderId, kind: "other" as const, qty: "1" })));
}

/** Скільки боксів якого виду дано в оренду в замовленні. */
export type RentBoxLine = { boxTypeId: string; count: number };

/** Позиція оренди, готова до запису. */
export type RentItem = { title: string; qty: number; price: string; boxTypeId: string };

/**
 * Позиції оренди для замовлення. `total`: сума, яку вписали вручну (`null` — порахувати). Якщо вона
 * не збігається з порахованою, її ділимо між видами (D444). `fallback`:
 * ціни за бокс на випадок, коли ні клієнт, ні прайс ціни не мають (ціни із сайту).
 */
export async function planBoxRent(
  db: AnyPgDatabase,
  input: {
    clientId: string;
    date: string;
    boxes: RentBoxLine[];
    total?: string | null;
    fallback?: Record<string, number>;
  },
): Promise<RentItem[]> {
  const counts = new Map<string, number>();
  for (const line of input.boxes) {
    counts.set(line.boxTypeId, (counts.get(line.boxTypeId) ?? 0) + line.count);
  }
  if (counts.size === 0) return [];
  const types = await db
    .select({
      id: boxTypes.id,
      name: boxTypes.name,
      isClientOwned: boxTypes.isClientOwned,
      kind: boxTypes.kind,
    })
    .from(boxTypes)
    .where(inArray(boxTypes.id, [...counts.keys()]));
  const [client] = await db
    .select({ price: clients.boxRentPrice })
    .from(clients)
    .where(eq(clients.id, input.clientId));
  const lines: (RentItem & { known: boolean })[] = [];
  for (const [boxTypeId, qty] of counts) {
    const type = types.find((candidate) => candidate.id === boxTypeId);
    if (!type) throw new ValidationError("Тип тари для оренди не знайдено.");
    if (type.isClientOwned || type.kind !== "ice") {
      throw new ValidationError(`«${type.name}» не наш бокс для льоду: в оренду його не дати.`);
    }
    const fallback = input.fallback?.[boxTypeId];
    const price =
      client?.price ??
      (await resolveBoxPrice(db, boxTypeId, input.date, "box_rent")) ??
      (fallback && fallback > 0 ? fallback.toFixed(2) : null);
    lines.push({
      title: `${RENT_TITLE} ${type.name}`,
      qty,
      price: price ?? "0.00",
      boxTypeId,
      known: price !== null,
    });
  }
  const sum = lines.reduce((total, line) => total + line.qty * Number(line.price), 0);
  const total = input.total ?? null;
  if (total !== null && Math.abs(sum - Number(total)) >= 0.005) {
    if (lines.length === 1) {
      return [{ title: RENT_TITLE, qty: 1, price: total, boxTypeId: lines[0]!.boxTypeId }];
    }
    return splitTotal(lines, total).map(({ title, qty, price, boxTypeId }) => ({
      title,
      qty,
      price,
      boxTypeId,
    }));
  }
  const missing = lines.filter((line) => !line.known);
  if (missing.length > 0) {
    const names = missing.map((line) => `«${line.title.slice(RENT_TITLE.length + 1)}»`).join(", ");
    throw new ValidationError(
      `Немає ціни оренди для ${names}: внесіть її на «Прайсі» або вкажіть суму оренди.`,
    );
  }
  return lines.map(({ title, qty, price, boxTypeId }) => ({ title, qty, price, boxTypeId }));
}

/**
 * Записує позиції оренди замість наявних (у межах транзакції збереження). Ті самі позиції нічого не
 * переписують, тож журнал змін не засмічується.
 */
export async function replaceBoxRent(
  tx: AnyPgDatabase,
  orderId: string,
  items: RentItem[],
): Promise<void> {
  const where = and(
    eq(orderItems.orderId, orderId),
    eq(orderItems.kind, "other"),
    isNull(orderItems.productId),
    isNotNull(orderItems.boxTypeId),
  );
  const current = await tx
    .select({
      title: orderItems.title,
      qty: orderItems.qty,
      price: orderItems.price,
      boxTypeId: orderItems.boxTypeId,
    })
    .from(orderItems)
    .where(where);
  const key = (row: { title: string; qty: number; price: string; boxTypeId: string | null }) =>
    `${row.boxTypeId}|${row.title}|${row.qty}|${Number(row.price).toFixed(2)}`;
  const before = current.map((row) => key({ ...row, qty: parseDecimal(row.qty) })).sort();
  const after = items.map(key).sort();
  if (before.length === after.length && before.every((value, index) => value === after[index])) {
    return;
  }
  await tx.delete(orderItems).where(where);
  for (const item of items) {
    await tx.insert(orderItems).values({
      orderId,
      kind: "other",
      title: item.title,
      qty: String(item.qty),
      unit: "шт",
      price: item.price,
      boxTypeId: item.boxTypeId,
    });
  }
}
