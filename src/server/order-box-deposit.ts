import { and, eq, inArray } from "drizzle-orm";
import { boxTypes, clients, orderDepositOutcomes, orderItems } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { parseDecimal } from "@/utils/orderMath";
import { ValidationError } from "./errors";
import { productIdByCode, resolveBoxPrice } from "./product-prices";
import type { RentBoxLine } from "./order-box-rent";

/**
 * Застава за орендовані бокси (D365): позиції «Інше» з товаром «Застава за бокс» і видом бокса, по
 * одній на вид (кількість × застава з прайсу на дату замовлення). Входить у суму замовлення, тож
 * незаплачена застава стає боргом клієнта, але у виручку не йде, доки бокс не позначено
 * неповерненим. Клієнт «Без застави» її не має. Суму можна виправити: тоді це один рядок на всю
 * суму, а нуль прибирає заставу.
 */

const MAX_DEPOSIT = 1_000_000;
export const DEPOSIT_TITLE = "Застава за бокс";
export const DEPOSIT_PRODUCT_CODE = "box_deposit";

/** Позиція застави, готова до запису. */
export type DepositItem = { title: string; qty: number; price: string; boxTypeId: string };

/**
 * Виправлена сума застави: порожньо — порахувати (`null`), інакше сума з копійками («0.00» —
 * застави немає).
 */
export function parseDepositPrice(input: string | number | null | undefined): string | null {
  if (input === null || input === undefined || String(input).trim() === "") return null;
  const value = typeof input === "number" ? input : parseDecimal(input);
  if (!Number.isFinite(value)) throw new ValidationError("Сума застави має бути числом.");
  if (value < 0) throw new ValidationError("Сума застави не може бути від'ємною.");
  if (value > MAX_DEPOSIT) throw new ValidationError("Надто велика сума застави: перевірте число.");
  return value.toFixed(2);
}

/**
 * Позиції застави для орендованих боксів. `total`: сума, яку вписали вручну (`null` — порахувати).
 * Якщо вона збігається з порахованою, лишаються рядки за видами, нуль прибирає заставу, інша сума
 * стає одним рядком. Вид бокса без застави в прайсі застави не має. Бокси перевіряє `planBoxRent`,
 * тож тут вони вже наші.
 */
export async function planBoxDeposit(
  db: AnyPgDatabase,
  input: {
    clientId: string;
    date: string;
    boxes: RentBoxLine[];
    total?: string | null;
    /** Застава за бокс на випадок, коли в прайсі її немає (застава із сайту). */
    fallback?: Record<string, number>;
  },
): Promise<DepositItem[]> {
  const counts = new Map<string, number>();
  for (const line of input.boxes) {
    counts.set(line.boxTypeId, (counts.get(line.boxTypeId) ?? 0) + line.count);
  }
  if (counts.size === 0) return [];
  const total = input.total ?? null;
  if (total !== null && Number(total) === 0) return [];
  const [client] = await db
    .select({ noDeposit: clients.noBoxDeposit })
    .from(clients)
    .where(eq(clients.id, input.clientId));
  const types = await db
    .select({ id: boxTypes.id, name: boxTypes.name })
    .from(boxTypes)
    .where(inArray(boxTypes.id, [...counts.keys()]));
  const firstType = [...counts.keys()][0]!;
  // Клієнт «Без застави»: заставу додає лише сума, вписана вручну.
  if (client?.noDeposit) {
    return total === null
      ? []
      : [{ title: DEPOSIT_TITLE, qty: 1, price: total, boxTypeId: firstType }];
  }
  const lines: (DepositItem & { known: boolean })[] = [];
  for (const [boxTypeId, qty] of counts) {
    const name = types.find((type) => type.id === boxTypeId)?.name ?? "";
    const fallback = input.fallback?.[boxTypeId];
    const price =
      (await resolveBoxPrice(db, boxTypeId, input.date, DEPOSIT_PRODUCT_CODE)) ??
      (fallback && fallback > 0 ? fallback.toFixed(2) : null);
    lines.push({
      title: `${DEPOSIT_TITLE} ${name}`.trim(),
      qty,
      price: price ?? "0.00",
      boxTypeId,
      known: price !== null,
    });
  }
  const sum = lines.reduce((acc, line) => acc + line.qty * Number(line.price), 0);
  if (total !== null && Math.abs(sum - Number(total)) >= 0.005) {
    return [{ title: DEPOSIT_TITLE, qty: 1, price: total, boxTypeId: firstType }];
  }
  // Виду бокса без застави в прайсі (46 л, Роман 18.12.2026): застави за нього немає.
  const known = lines.filter((line) => line.known && Number(line.price) > 0);
  return known.map(({ title, qty, price, boxTypeId }) => ({ title, qty, price, boxTypeId }));
}

/** Чим закінчилась застава замовлення (D365), `null` — ще в нас. */
export async function depositOutcomeOf(
  db: AnyPgDatabase,
  orderId: string,
): Promise<"returned" | "kept" | null> {
  const [row] = await db
    .select({ outcome: orderDepositOutcomes.outcome })
    .from(orderDepositOutcomes)
    .where(eq(orderDepositOutcomes.orderId, orderId));
  return (row?.outcome as "returned" | "kept" | undefined) ?? null;
}

/**
 * Записує позиції застави замість наявних (у межах транзакції збереження). Ті самі позиції нічого
 * не переписують. Закриту заставу (повернено чи бокс не повернули) змінити не можна: спершу
 * скасувати позначку.
 */
export async function replaceBoxDeposit(
  tx: AnyPgDatabase,
  orderId: string,
  items: DepositItem[],
): Promise<void> {
  const productId = await productIdByCode(tx, DEPOSIT_PRODUCT_CODE);
  const where = and(eq(orderItems.orderId, orderId), eq(orderItems.productId, productId));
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
  if ((await depositOutcomeOf(tx, orderId)) !== null) {
    throw new ValidationError(
      "Заставу цього замовлення вже закрито: спершу скасуйте позначку застави в картці замовлення.",
    );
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
      productId,
    });
  }
}

/**
 * Задає суму застави, коли форма не надсилала бокси оренди (у межах транзакції). `null` нічого не
 * міняє; та сама сума лишає рядки; інша замінює їх одним, нуль прибирає.
 */
export async function saveBoxDepositTotal(
  tx: AnyPgDatabase,
  orderId: string,
  total: string | null,
): Promise<void> {
  if (total === null) return;
  const productId = await productIdByCode(tx, DEPOSIT_PRODUCT_CODE);
  const current = await tx
    .select({ qty: orderItems.qty, price: orderItems.price, boxTypeId: orderItems.boxTypeId })
    .from(orderItems)
    .where(and(eq(orderItems.orderId, orderId), eq(orderItems.productId, productId)));
  const sum = current.reduce(
    (acc, row) => acc + parseDecimal(row.qty) * parseDecimal(row.price),
    0,
  );
  if (Math.abs(sum - Number(total)) < 0.005) return;
  const boxTypeId = current[0]?.boxTypeId;
  if (!boxTypeId) {
    throw new ValidationError("Застава буває лише з боксами в оренді: позначте бокс «В оренду».");
  }
  await replaceBoxDeposit(
    tx,
    orderId,
    Number(total) === 0 ? [] : [{ title: DEPOSIT_TITLE, qty: 1, price: total, boxTypeId }],
  );
}
