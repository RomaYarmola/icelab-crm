import { and, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { orders } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { shiftMonth } from "@/utils/month";
import { parseInput } from "./errors";
import { type AppUser, requirePermission } from "./guards";
import { SUMMARY_STATUSES } from "./month-summary";
import { listOrders, type OrderListPage } from "./orders";
import { isOwnLocationOnly } from "./permissions";

/**
 * Вкладка «Замовлення» в картці клієнта (ТЗ 6.5, D244): останні замовлення частинами по 20 і
 * кілограми по місяцях за останні 12 місяців. Права й локація як у списку замовлень: старший
 * локації бачить лише замовлення своєї локації, сум не отримує.
 */

export const CLIENT_ORDERS_PAGE_SIZE = 20;
export const CLIENT_MONTHS = 12;

export type ClientMonthKg = { month: string; kg: number };

/** Перша частина замовлень клієнта (нові першими); далі «Показати ще» через `listOrders`. */
export function listClientOrders(
  db: AnyPgDatabase,
  actor: AppUser,
  clientId: string,
  offset = 0,
): Promise<OrderListPage> {
  return listOrders(db, actor, { clientId, offset, limit: CLIENT_ORDERS_PAGE_SIZE });
}

/**
 * Кг на продаж по місяцях: поточний місяць і 11 попередніх, старші першими. Рахуємо як в аналітиці
 * (D204): за датою виконання, без чернеток, скасованих і видалених, тож цифри збігаються з панеллю.
 * Місяці без замовлень мають 0.
 */
export async function listClientMonthlyKg(
  db: AnyPgDatabase,
  actor: AppUser,
  clientId: string,
  today: string,
): Promise<ClientMonthKg[]> {
  requirePermission(actor, "orders", "read", { anyLocation: true });
  const id = parseInput(z.uuid("Некоректний ідентифікатор."), clientId);
  const last = today.slice(0, 7);
  const months = Array.from({ length: CLIENT_MONTHS }, (_, index) =>
    shiftMonth(last, index - (CLIENT_MONTHS - 1)),
  );

  const ownLocation = isOwnLocationOnly(actor.role, "orders");
  if (ownLocation && !actor.locationId) return months.map((month) => ({ month, kg: 0 }));

  const month = sql<string>`to_char(${orders.orderDate}, 'YYYY-MM')`;
  const rows = await db
    .select({ month, kg: sql<string>`coalesce(sum(${orders.kgSold}), 0)` })
    .from(orders)
    .where(
      and(
        eq(orders.clientId, id),
        isNull(orders.deletedAt),
        inArray(orders.status, [...SUMMARY_STATUSES]),
        gte(orders.orderDate, `${months[0]}-01`),
        lt(orders.orderDate, `${shiftMonth(last, 1)}-01`),
        ...(ownLocation ? [eq(orders.locationId, actor.locationId!)] : []),
      ),
    )
    .groupBy(month);

  const byMonth = new Map(rows.map((row) => [row.month, Number(row.kg)]));
  return months.map((key) => ({ month: key, kg: byMonth.get(key) ?? 0 }));
}
