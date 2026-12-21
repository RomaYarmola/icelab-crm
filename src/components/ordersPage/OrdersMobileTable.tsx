import Link from "next/link";
import type { OrderListItem } from "@/server/order-views";
import { formatMoney, formatNumber } from "@/utils/formatNumber";
import { parseDecimal } from "@/utils/orderMath";
import { getCardClassName } from "../shared/cards/cardStyles";
import StatusChip from "../shared/chips/StatusChip";
import OrderMoneyMark from "./OrderMoneyMark";

/**
 * Замовлення дня таблицею на телефоні (D346), як `.mtbl` у прототипі: у білій картці рядок на
 * замовлення — клієнт і вага, під ними статус з кодом і льодом та сума. Веде на картку замовлення.
 */
export default function OrdersMobileTable({ orders }: { orders: OrderListItem[] }) {
  return (
    <ul className={getCardClassName({ className: "overflow-hidden px-0 py-0" })}>
      {orders.map((order) => (
        <li key={order.id} className="border-grey-border not-first:border-t">
          <Link
            href={`/orders/${order.id}`}
            className="grid min-h-16 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-4 py-3 transition active:bg-ice"
          >
            <span className="truncate text-h3 font-semibold text-navy">{order.clientName}</span>
            <span className="text-right text-lead font-bold whitespace-nowrap text-navy tabular-nums">
              {formatNumber(parseDecimal(order.kgSold))}
              <small className="ml-0.5 text-small font-semibold text-grey-muted">кг</small>
            </span>
            <span className="flex min-w-0 items-center gap-2">
              <StatusChip
                status={order.status}
                deliveryMethod={order.deliveryMethod}
                className="shrink-0"
              />
              <small className="truncate text-small text-grey-muted">
                {[order.clientCode, order.iceTypeName].filter(Boolean).join(" · ")}
              </small>
            </span>
            <span className="text-right text-caption font-semibold whitespace-nowrap text-grey-text tabular-nums">
              {order.total !== undefined
                ? formatMoney(parseDecimal(order.total))
                : `№ ${order.number ?? "—"}`}
            </span>
            {order.moneyReceived || order.payMark ? (
              <span className="col-span-2 flex">
                <OrderMoneyMark order={order} />
              </span>
            ) : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}
