import { eq, sql } from "drizzle-orm";
import { orders, settings } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import {
  canSettleByCash,
  type CashSummary,
  DEFAULT_CASH_TOLERANCE_UAH,
  kopecksToUah,
  summarizeCash,
  toKopecks,
} from "./cash-rules";
import { loadReceivedKopecks } from "./order-money";

/**
 * Зв'язок готівки зі статусом замовлення (D67, ТЗ 5.1): коли прийнято всю суму, а замовлення вже
 * відправлене (чи самовивіз запакований), система сама ставить «Оплачено». Функції працюють усередині
 * чужої транзакції із заблокованим замовленням: самі транзакції не відкривають. Окремий модуль, щоб
 * `order-status.ts` (переходи) і `cash.ts` (записи) не залежали одне від одного по колу.
 */

type OrderRow = typeof orders.$inferSelect;

export const CASH_TOLERANCE_KEY = "payment.amount_tolerance_uah";

/** Примітка в історії статусів, коли «Оплачено» поставила готівка. */
export const CASH_PAID_NOTE = "Оплачено автоматично: готівку прийнято повністю";

/** Допуск суми, грн (`payment.amount_tolerance_uah`, за замовчуванням 0, D117). */
export async function loadCashTolerance(db: AnyPgDatabase): Promise<number> {
  const [row] = await db
    .select({ value: settings.value })
    .from(settings)
    .where(eq(settings.key, CASH_TOLERANCE_KEY))
    .limit(1);
  const value = row?.value;
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : DEFAULT_CASH_TOLERANCE_UAH;
}

/**
 * Підсумок грошей по замовленню: готівка й платежі з банку разом. Після зміни способу оплати
 * отримане раніше лишається отриманим, і з клієнта не просять його вдруге.
 */
export async function loadOrderMoney(
  db: AnyPgDatabase,
  order: Pick<OrderRow, "id" | "total">,
): Promise<CashSummary> {
  const received = (await loadReceivedKopecks(db, [order.id])).get(order.id) ?? 0;
  return summarizeCash(
    order.total,
    [{ amount: kopecksToUah(received), reversed: false }],
    await loadCashTolerance(db),
  );
}

/**
 * Ставить «Оплачено», якщо готівку прийнято повністю і статус це дозволяє (із «Відправлено», для
 * самовивозу ще із «Запаковано»). Викликати в транзакції після блокування замовлення; `order` це
 * його актуальний рядок. Повертає, чи статус змінено.
 */
export async function settleCashPayment(db: AnyPgDatabase, order: OrderRow): Promise<boolean> {
  if (order.deletedAt || order.paymentKind !== "cash") return false;
  if (!canSettleByCash(order.status, order.deliveryMethod)) return false;
  const summary = await loadOrderMoney(db, order);
  if (!summary.paid) return false;
  // Запис в історії статусів: чому замовлення оплачене (примітку читає тригер бази).
  await db.execute(sql`select set_config('app.change_note', ${CASH_PAID_NOTE}, true)`);
  await db
    .update(orders)
    .set({ status: "paid", paidAt: new Date() })
    .where(eq(orders.id, order.id));
  return true;
}

/** Примітка в історії статусів, коли «Оплачено» поставив платіж з банку (B13). */
export const BANK_PAID_NOTE = "Оплачено автоматично: платіж з банку покрив суму замовлення";

/**
 * Ставить «Оплачено», якщо платежі з банку покрили суму (з допуском) і замовлення вже «Відправлено».
 * Лише для оплати ФОП і компанії. Викликати в транзакції після блокування замовлення.
 */
export async function settleBankPayment(db: AnyPgDatabase, order: OrderRow): Promise<boolean> {
  if (order.deletedAt || (order.paymentKind !== "fop" && order.paymentKind !== "company")) {
    return false;
  }
  if (order.status !== "shipped") return false;
  const summary = await loadOrderMoney(db, order);
  if (!summary.paid) return false;
  await db.execute(sql`select set_config('app.change_note', ${BANK_PAID_NOTE}, true)`);
  await db
    .update(orders)
    .set({ status: "paid", paidAt: new Date() })
    .where(eq(orders.id, order.id));
  return true;
}

/** Примітка в історії статусів, коли після зміни ціни отриманого вже не вистачає (D417). */
export const UNDERPAID_NOTE =
  "Знято «Оплачено»: після зміни ціни отримано менше за суму замовлення";

/**
 * Приводить статус до грошей після зміни суми (D417). Отримане вже покриває нову суму: «Оплачено».
 * Отримане покривало стару суму, а нову ні: оплачене замовлення повертається на крок назад, і
 * недоплата знову в боргах. «Оплачено», яке власник поставив вручну без записаних грошей, не чіпаємо.
 * Викликати в транзакції після блокування; `order` це рядок уже з новою сумою.
 */
export async function resettleAfterTotalChange(
  db: AnyPgDatabase,
  order: OrderRow,
  previousTotal: string,
): Promise<"paid" | "reopened" | null> {
  if (order.status !== "paid") return (await settlePayment(db, order)) ? "paid" : null;
  const before = await loadOrderMoney(db, { id: order.id, total: previousTotal });
  const now = await loadOrderMoney(db, order);
  if (toKopecks(order.total) <= toKopecks(previousTotal) || !before.paid || now.paid) return null;
  await db.execute(sql`select set_config('app.change_note', ${UNDERPAID_NOTE}, true)`);
  // Самовивіз могли оплатити просто із «Запаковано»: «Відправлено» в нього не було.
  await db
    .update(orders)
    .set({ status: order.shippedAt ? "shipped" : "packed", paidAt: null })
    .where(eq(orders.id, order.id));
  return "reopened";
}

/** Готівка чи банк за способом оплати замовлення: єдина точка «чи вже оплачене» для переходів статусів. */
export async function settlePayment(db: AnyPgDatabase, order: OrderRow): Promise<boolean> {
  return order.paymentKind === "cash" ? settleCashPayment(db, order) : settleBankPayment(db, order);
}
