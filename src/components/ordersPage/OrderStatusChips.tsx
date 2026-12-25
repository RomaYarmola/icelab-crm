import type { OrderListItem } from "@/server/order-views";
import StatusChip from "../shared/chips/StatusChip";

/**
 * Статус замовлення, а для оплаченого чи закритого ще й «Відправлено» (D405): оплата заступає
 * попередній статус, і без другої мітки не видно, що посилка вже поїхала. Для власної доставки це
 * «Доставлено», для самовивозу «Видано» (D367). Розташування міток задає той, хто їх показує.
 */
export default function OrderStatusChips({
  order,
}: {
  order: Pick<OrderListItem, "status" | "deliveryMethod" | "isShipped">;
}) {
  return (
    <>
      <StatusChip
        status={order.status}
        deliveryMethod={order.deliveryMethod}
        className="shrink-0"
      />
      {order.isShipped ? (
        <StatusChip status="shipped" deliveryMethod={order.deliveryMethod} className="shrink-0" />
      ) : null}
    </>
  );
}
