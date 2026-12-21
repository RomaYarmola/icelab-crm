import { sql } from "drizzle-orm";
import { rowsOf } from "./rows";
import type { AnyPgDatabase } from "./types";

/**
 * Бізнес-дані, які очищає `npm run staging:wipe`: усе, що створюють люди й міграція з таблиць.
 * Довідники, налаштування й акаунти лишаються (список нижче).
 *
 * Кожна таблиця схеми `public` має бути рівно в одному зі списків: це перевіряє тест
 * `tests/db/wipe.test.ts`, тож нова таблиця не пройде CI, доки її не віднесено до одного з них.
 */
export const STAGING_WIPE_TABLES = [
  "audit_log",
  "box_debts_legacy",
  "migration_rows",
  "migration_runs",
  "box_events",
  "boxes",
  "cash_entries",
  "client_addresses",
  "client_contacts",
  "client_own_boxes",
  "client_prices",
  "clients",
  "co2_adjustments",
  "co2_receipts",
  "exports",
  "finance_months",
  "ice_writeoffs",
  "intake_draft_cards",
  "intake_messages",
  "ledger_entries",
  "ledger_fixed_amounts",
  "np_scan_sheets",
  "order_boxes",
  "order_deposit_outcomes",
  "order_items",
  "order_payment_links",
  "order_price_changes",
  "order_schedules",
  "order_status_history",
  "orders",
  "payment_matches",
  "payments",
  "reminders",
  "shipment_returns",
  "shipments",
  "site_leads",
] as const;

/** Те, що очищення не чіпає: акаунти, налаштування, довідники, службові журнали й зв'язок із Telegram. */
export const STAGING_KEEP_TABLES = [
  "bank_accounts",
  "box_types",
  "client_applications",
  "client_statuses",
  "co2_norms",
  "commission_rates",
  "default_prices",
  "error_log",
  "fx_rates",
  "ice_types",
  "integration_logs",
  "ledger_categories",
  "locations",
  "login_failures",
  "np_cities",
  "np_sync_state",
  "np_warehouses",
  "order_sources",
  "product_prices",
  "products",
  "profiles",
  "regions",
  "sales_plans",
  "settings",
  "telegram_link_codes",
  "telegram_sessions",
] as const;

export type TableCounts = Record<string, number>;

/** Кількість рядків у кожній із таблиць `public`. */
export async function countTables(
  db: AnyPgDatabase,
  tables: readonly string[],
): Promise<TableCounts> {
  const counts: TableCounts = {};
  for (const table of tables) {
    const rows = rowsOf<{ n: number | string }>(
      await db.execute(
        sql`select count(*)::int as n from ${sql.identifier("public")}.${sql.identifier(table)}`,
      ),
    );
    counts[table] = Number(rows[0]?.n ?? 0);
  }
  return counts;
}

/**
 * Видаляє всі бізнес-дані (`STAGING_WIPE_TABLES`) і скидає їхні лічильники (зокрема номер
 * замовлення), в одній транзакції. Повертає, скільки рядків було до очищення в кожній таблиці
 * (`wiped`) і в тих, що лишаються (`kept`).
 *
 * Звичайний `DELETE` тут не підходить: тригери не дають видаляти готівку й журнал. `TRUNCATE`
 * рядкових тригерів не запускає, тож обходимося без вимкнення тригерів. Свідомо без `CASCADE`:
 * якщо таблиця, що лишається, посилається на таку, що очищається, Postgres відмовить, а не зітре її
 * мовчки, і транзакція відкотиться. Після очищення перевіряємо, що в таблицях порожньо.
 *
 * ТІЛЬКИ ДЛЯ STAGING. Захист від запуску не там лежить у `scripts/staging-wipe.ts`.
 */
export async function wipeBusinessData(
  db: AnyPgDatabase,
): Promise<{ wiped: TableCounts; kept: TableCounts }> {
  return db.transaction(async (tx) => {
    const wiped = await countTables(tx, STAGING_WIPE_TABLES);
    const kept = await countTables(tx, STAGING_KEEP_TABLES);

    const list = sql.join(
      STAGING_WIPE_TABLES.map((table) => sql`${sql.identifier("public")}.${sql.identifier(table)}`),
      sql`, `,
    );
    await tx.execute(sql`truncate table ${list} restart identity`);

    const left = Object.entries(await countTables(tx, STAGING_WIPE_TABLES)).filter(
      ([, count]) => count > 0,
    );
    if (left.length > 0) {
      throw new Error(`Після очищення лишилися рядки: ${left.map(([name]) => name).join(", ")}.`);
    }
    return { wiped, kept };
  });
}
