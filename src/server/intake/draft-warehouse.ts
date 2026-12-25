import { eq } from "drizzle-orm";
import { orders } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";

/** Відділення з довідника, вибране для чернетки. */
export type WarehousePick = {
  cityRef: string;
  warehouseRef: string;
  number: string | null;
  /** «Вінниця, Відділення №20 …: вул. Гетьмана Мазепи, 8а». */
  text: string;
};

type Order = typeof orders.$inferSelect;

/** Відділення, яке бот вибрав для чернетки без збереженої адреси; `null`, якщо воно не діє. */
export function draftWarehouse(
  order: Pick<Order, "status" | "addressId" | "deliveryMethod" | "npDeliveryKind" | "draftPayload">,
): WarehousePick | null {
  if (order.status !== "draft" || order.addressId !== null) return null;
  if (order.deliveryMethod !== "np" || order.npDeliveryKind === "courier") return null;
  return (order.draftPayload as { npWarehouse?: WarehousePick | null } | null)?.npWarehouse ?? null;
}

/** Те саме для форми чернетки, яка самого замовлення з розбором не отримує. */
export async function loadDraftWarehouse(
  db: AnyPgDatabase,
  orderId: string,
): Promise<WarehousePick | null> {
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId));
  return order ? draftWarehouse(order) : null;
}
