import { and, inArray, isNull, sql } from "drizzle-orm";
import { unionAll } from "drizzle-orm/pg-core";
import { cashEntries, paymentMatches } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { toKopecks } from "./cash-rules";

/**
 * Скільки грошей уже отримано по замовленнях, копійки: прив'язані платежі з банку й несторнована
 * готівка разом. Спосіб оплати могли змінити після того, як частину вже заплатили, тож залишок
 * завжди рахуємо від обох джерел. Замовлень без грошей у відповіді немає.
 */
export async function loadReceivedKopecks(
  db: AnyPgDatabase,
  orderIds: readonly string[],
): Promise<Map<string, number>> {
  if (orderIds.length === 0) return new Map();
  const ids = [...orderIds];
  const bank = db
    .select({ orderId: paymentMatches.orderId, amount: paymentMatches.amount })
    .from(paymentMatches)
    .where(inArray(paymentMatches.orderId, ids));
  const cash = db
    .select({ orderId: cashEntries.orderId, amount: cashEntries.amount })
    .from(cashEntries)
    .where(and(inArray(cashEntries.orderId, ids), isNull(cashEntries.reversedAt)));
  const money = unionAll(bank, cash).as("money");
  const sums = await db
    .select({ orderId: money.orderId, sum: sql<string>`sum(${money.amount})` })
    .from(money)
    .groupBy(money.orderId);
  return new Map(sums.map((row) => [row.orderId, toKopecks(row.sum)]));
}
