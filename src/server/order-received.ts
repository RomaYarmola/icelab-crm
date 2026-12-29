import type { OrderStatus } from "@/constants/constants";
import type { AnyPgDatabase } from "@/db/types";
import { kopecksToUah, summarizeCash } from "./cash-rules";
import { loadCashTolerance } from "./cash-settlement";
import { loadReceivedKopecks } from "./order-money";

/**
 * Гроші, які вже є по замовленню, ще не позначеному «Оплачено» (D295): прив'язані платежі з банку
 * й несторнована готівка. Лише для показу: статус і `paid_at` не змінюються (D190). Без платника й
 * призначення платежу. Кому віддавати, вирішує той, хто викликає: суми лише з правом
 * `order_money`, решті лише «є чи немає» (D377).
 */

/** Скільки вже отримано, гривні рядком, і чи це вся сума (з допуском, як для «Оплачено»). */
export type MoneyReceived = { amount: string; full: boolean };

type Row = { id: string; status: OrderStatus; total: string };

const SETTLED_STATUSES: readonly OrderStatus[] = ["paid", "closed"];

/**
 * По замовленнях без грошей і вже оплачених у відповіді нічого немає. Гроші всіх замовлень читаються
 * одним запитом, тож список не робить запиту на кожен рядок.
 */
export async function loadMoneyReceived(
  db: AnyPgDatabase,
  rows: readonly Row[],
): Promise<Map<string, MoneyReceived>> {
  const result = new Map<string, MoneyReceived>();
  const open = rows.filter((row) => !SETTLED_STATUSES.includes(row.status));
  if (open.length === 0) return result;
  const sumBy = await loadReceivedKopecks(
    db,
    open.map((row) => row.id),
  );
  if (sumBy.size === 0) return result;

  const tolerance = await loadCashTolerance(db);
  for (const row of open) {
    const sum = sumBy.get(row.id);
    if (sum === undefined) continue;
    const summary = summarizeCash(
      row.total,
      [{ amount: kopecksToUah(sum), reversed: false }],
      tolerance,
    );
    result.set(row.id, { amount: kopecksToUah(summary.received), full: summary.paid });
  }
  return result;
}
