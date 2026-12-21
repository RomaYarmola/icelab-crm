import type { OrderListItem, PayMark } from "@/server/order-views";
import { PAYMENT_KIND_LABELS } from "@/constants/orders";
import { formatMoney } from "@/utils/formatNumber";
import { parseDecimal } from "@/utils/orderMath";
import Tag, { type TagVariant } from "../shared/chips/Tag";
import MoneyReceivedNote from "./MoneyReceivedNote";

const VARIANTS: Record<PayMark["state"], TagVariant> = {
  paid: "green",
  partial: "amber",
  unpaid: "outline",
};

/** Підпис стану оплати; сума є лише тоді, коли гроші беруть готівкою. */
export function payMarkText({ state, kind, cashDue }: PayMark): string {
  const due = cashDue === undefined ? null : formatMoney(parseDecimal(cashDue));
  if (state === "paid") return "Гроші отримано";
  if (state === "partial") return due ? `Частково, ще ${due}` : "Отримано частково";
  if (kind === "unknown") return "Не оплачено";
  if (due) return `Взяти готівкою ${due}`;
  return `Не оплачено, ${kind === "cash" ? "готівка" : PAYMENT_KIND_LABELS[kind]}`;
}

/**
 * Чи є гроші по замовленню, поруч зі статусом. Хто бачить суми, має «гроші отримано» чи «отримано X
 * з Y» (D295); старший локації бачить мітку без суми замовлення (D377), щоб при видачі знати, чи
 * брати гроші. Сервер віддає ролі лише одне з двох.
 */
export default function OrderMoneyMark({
  order,
}: {
  order: Pick<OrderListItem, "moneyReceived" | "total" | "payMark">;
}) {
  if (order.moneyReceived && order.total !== undefined) {
    return <MoneyReceivedNote received={order.moneyReceived} total={order.total} />;
  }
  if (order.payMark) {
    return (
      <Tag variant={VARIANTS[order.payMark.state]} className="self-start">
        {payMarkText(order.payMark)}
      </Tag>
    );
  }
  return null;
}
