import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { orderItems } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { parseDecimal } from "@/utils/orderMath";
import { ValidationError } from "./errors";

/**
 * Оренда боксів у замовленні (D268): позиції «Інше» з типом тари й без товару, їх створює заявка з
 * сайту. У формі зміни це одна сума «Оренда бокса»: її можна виправити чи прибрати. Додати оренду
 * там, де її не було, форма не дає.
 */

const MAX_RENT = 1_000_000;
const TITLE = "Оренда бокса";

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
 * Задає суму оренди (в межах транзакції збереження). Та сама сума нічого не переписує, тож рядки по
 * кожному виду бокса лишаються; інша замінює їх одним.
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
  await tx.insert(orderItems).values({
    orderId,
    kind: "other",
    title: current.length === 1 ? first.title : TITLE,
    qty: "1",
    unit: first.unit,
    price,
    boxTypeId: first.boxTypeId,
  });
}
