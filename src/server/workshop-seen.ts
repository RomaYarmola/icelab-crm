import { and, asc, eq, inArray } from "drizzle-orm";
import { orderItems, orders } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import type { UserRole } from "./permissions";
import { loadOrderBoxLines } from "./order-boxes";

/**
 * «Нове» після зміни замовлення (D384). Менеджер може міняти замовлення, доки воно не запаковане, тож
 * цех, який його вже бачив, має помітити зміну: знімаємо «побачене», і картка знову «Нова» зі звуком.
 */

/**
 * Відбиток того, що важить для цеху: кг, вид льоду, тара, товари, дата й локація. Ціни, оплата,
 * адреса й коментарі сюди не входять: через них лід не переробляють.
 */
export async function workshopFingerprint(tx: AnyPgDatabase, orderId: string): Promise<string> {
  const [order] = await tx
    .select({
      locationId: orders.locationId,
      orderDate: orders.orderDate,
      iceTypeId: orders.iceTypeId,
      kgSold: orders.kgSold,
      kgToProduce: orders.kgToProduce,
      boxOwnership: orders.boxOwnership,
      boxCount: orders.boxCount,
    })
    .from(orders)
    .where(eq(orders.id, orderId));
  const items = await tx
    .select({
      kind: orderItems.kind,
      title: orderItems.title,
      qty: orderItems.qty,
      iceTypeId: orderItems.iceTypeId,
      kgToProduce: orderItems.kgToProduce,
      boxTypeId: orderItems.boxTypeId,
    })
    .from(orderItems)
    .where(
      and(eq(orderItems.orderId, orderId), inArray(orderItems.kind, ["ice", "box_sale", "other"])),
    )
    .orderBy(
      asc(orderItems.kind),
      asc(orderItems.sort),
      asc(orderItems.title),
      asc(orderItems.qty),
    );
  return JSON.stringify([order, items, await loadOrderBoxLines(tx, orderId)]);
}

/**
 * Повертає мітку «Нове», якщо відбиток змінився. Старший локації править кг сам у цеху, тож його
 * зміна мітки не ставить. Викликати в транзакції зміни, після всіх записів. Запаковані не чіпаємо.
 */
export async function markNewIfWorkshopChanged(
  tx: AnyPgDatabase,
  input: { orderId: string; before: string; role: UserRole },
): Promise<void> {
  if (input.role === "location_lead") return;
  if ((await workshopFingerprint(tx, input.orderId)) === input.before) return;
  await tx
    .update(orders)
    .set({ seenByProductionAt: null })
    .where(
      and(eq(orders.id, input.orderId), inArray(orders.status, ["confirmed", "in_production"])),
    );
}
