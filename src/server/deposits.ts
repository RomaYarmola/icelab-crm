import { and, asc, eq, isNull, ne, notExists, sql } from "drizzle-orm";
import { clients, orderDepositOutcomes, orderItems, orders, products } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { kopecksToUah, toKopecks } from "./cash-rules";
import { type AppUser, locationScope, requirePermission } from "./guards";

/** Незакрита застава замовлення: за що й скільки повернути клієнту, коли віддасть бокси (D365). */
export type OpenDeposit = {
  orderId: string;
  orderNumber: number | null;
  orderDate: string;
  clientId: string;
  clientName: string;
  clientCode: string;
  /** Бокси застави одним рядком: «2 × Малий 19 л». */
  boxesText: string;
  amount: string;
};

/**
 * Застави, які ще в нас (D365): замовлення з позиціями застави без позначки «повернено» чи «бокс не
 * повернули», без чернеток і скасованих. Старіші першими: їх раніше нагадати. Ролі, що бачать суми
 * замовлень; роль з локацією бачить лише свою.
 */
export async function listOpenDeposits(
  db: AnyPgDatabase,
  actor: AppUser,
): Promise<{ items: OpenDeposit[]; total: string }> {
  requirePermission(actor, "order_money", "read");
  const scoped = locationScope(actor);
  const rows = await db
    .select({
      orderId: orders.id,
      orderNumber: orders.number,
      orderDate: orders.orderDate,
      clientId: clients.id,
      clientName: clients.name,
      clientCode: clients.code,
      title: orderItems.title,
      qty: orderItems.qty,
      amount: orderItems.amount,
    })
    .from(orderItems)
    .innerJoin(products, eq(products.id, orderItems.productId))
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .innerJoin(clients, eq(clients.id, orders.clientId))
    .where(
      and(
        eq(products.code, "box_deposit"),
        isNull(orders.deletedAt),
        ne(orders.status, "draft"),
        ne(orders.status, "cancelled"),
        ...(scoped ? [eq(orders.locationId, scoped)] : []),
        notExists(
          db
            .select({ one: sql`1` })
            .from(orderDepositOutcomes)
            .where(eq(orderDepositOutcomes.orderId, orders.id)),
        ),
      ),
    )
    .orderBy(asc(orders.orderDate), asc(orders.number), asc(orderItems.createdAt));

  const byOrder = new Map<string, OpenDeposit & { kopecks: number; parts: string[] }>();
  for (const row of rows) {
    const entry = byOrder.get(row.orderId) ?? {
      orderId: row.orderId,
      orderNumber: row.orderNumber,
      orderDate: row.orderDate,
      clientId: row.clientId,
      clientName: row.clientName,
      clientCode: row.clientCode,
      boxesText: "",
      amount: "0.00",
      kopecks: 0,
      parts: [],
    };
    entry.kopecks += toKopecks(row.amount);
    // «Застава за бокс Малий 19 л» → «1 × Малий 19 л»; виправлена сума одним рядком без виду.
    const name = row.title.replace(/^Застава за бокс\s*/, "");
    if (name) entry.parts.push(`${Number(row.qty)} × ${name}`);
    byOrder.set(row.orderId, entry);
  }
  let total = 0;
  const items = [...byOrder.values()].map(({ kopecks, parts, ...item }) => {
    total += kopecks;
    return { ...item, boxesText: parts.join(", "), amount: kopecksToUah(kopecks) };
  });
  return { items, total: kopecksToUah(total) };
}
