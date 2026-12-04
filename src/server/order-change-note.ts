import { orderStatusHistory } from "@/db/schema";
import type { OrderStatus } from "@/constants/constants";
import type { AnyPgDatabase } from "@/db/types";

/**
 * Причина зміни замовлення без зміни статусу (D58, ТЗ 5.1). Тригер історії пише лише переходи
 * статусу, тож причину зберігаємо окремим рядком історії з тим самим статусом «було» і «стало».
 * На картці такий рядок показується як «Змінено замовлення» з причиною, автором і часом.
 * Викликати всередині транзакції `withActor`, разом із самою зміною.
 */
export async function recordChangeNote(
  tx: AnyPgDatabase,
  input: { orderId: string; status: OrderStatus; actorId: string; note: string | undefined },
): Promise<void> {
  const note = input.note?.trim();
  if (!note) return;
  await tx.insert(orderStatusHistory).values({
    orderId: input.orderId,
    fromStatus: input.status,
    toStatus: input.status,
    changedBy: input.actorId,
    note,
  });
}
