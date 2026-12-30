import { DELIVERY_METHOD_LABELS } from "@/constants/orders";
import type { CashOrderView } from "@/server/cash";
import { CASH_RECEIVING_STATUSES, reversalBlockedHint } from "@/server/cash-rules";
import { formatMoney } from "@/utils/formatNumber";
import { formatIsoDate } from "@/utils/isoDate";
import { parseDecimal } from "@/utils/orderMath";
import Tag from "../shared/chips/Tag";
import Text from "../shared/texts/Text";
import ModalButton from "../shared/modal/ModalButton";
import CashIcon from "../shared/icons/CashIcon";
import PlusIcon from "../shared/icons/PlusIcon";
import HistoryIcon from "../shared/icons/HistoryIcon";
import OrdersIcon from "../shared/icons/OrdersIcon";
import RowItem from "../shared/rowList/RowItem";
import RowMenu, { type RowMenuItem } from "../shared/rowList/RowMenu";
import CashEntryForm from "./CashEntryForm";
import type { CashActions } from "./cashTypes";
import ReverseEntryForm from "./ReverseEntryForm";

interface CashOrderCardProps {
  order: CashOrderView;
  /** Власник і старший локації записують готівку; менеджер і бухгалтер лише дивляться. */
  canRecord: boolean;
  /** Сторно лише власник (D69). */
  canReverse: boolean;
  /** Показувати локацію (коли екран охоплює кілька локацій). */
  showLocation: boolean;
  /** Показувати дату замовлення (розділ «Не сплачено за минулі дні», D348). */
  showDate?: boolean;
  actions: CashActions;
}

const money = (value: string) => formatMoney(parseDecimal(value));

/** Хто перший: «Сплачено», «Оплачено вручну», «Частково» чи «Не сплачено» словом, не лише кольором. */
function paymentLabel(order: CashOrderView): string {
  if (order.paidManually) return "Оплачено вручну";
  if (order.isPaid) return "Сплачено";
  return order.isPartial ? "Частково" : "Не сплачено";
}

/**
 * Замовлення з готівковою оплатою на екрані «Готівка» (D67, D68): сума до сплати, прийнято, скільки
 * лишилось, записи з сторно і форма «Прийнято готівку». Старший локації бачить лише ці суми, а не
 * ціни за кг чи склад суми. Рядком спільного списку (D318).
 */
export default function CashOrderCard({
  order,
  canRecord,
  canReverse,
  showLocation,
  showDate = false,
  actions,
}: CashOrderCardProps) {
  const canAccept =
    canRecord &&
    !order.isPaid &&
    parseDecimal(order.remainingSum) > 0 &&
    (CASH_RECEIVING_STATUSES as readonly string[]).includes(order.status);
  const remaining = parseDecimal(order.remainingSum);
  const settled = order.status === "paid" || order.status === "closed";
  const hasActiveEntries = order.entries.some((entry) => !entry.isReversed);

  // Записи готівки рядками під сумами, як у прототипі; сторно кожного запису в меню «⋯» (D343).
  const entryLines = order.entries.map((entry) => (
    <span key={entry.id} className={entry.isReversed ? "text-grey-muted" : undefined}>
      {formatIsoDate(entry.receivedOn)} · {entry.receivedBy}
      {entry.enteredVia === "driver_bot" ? " (через бот)" : ""} ·{" "}
      <b className={entry.isReversed ? "font-semibold line-through" : "font-semibold text-navy"}>
        {money(entry.sumReceived)}
      </b>
      {entry.note ? ` · ${entry.note}` : ""}
      {entry.isReversed ? ` · сторновано: ${entry.reversalReason}` : ""}
    </span>
  ));
  const reversible =
    canReverse && !settled ? order.entries.filter((entry) => !entry.isReversed) : [];
  const menuItems: RowMenuItem[] = [
    { label: "Відкрити замовлення", icon: <OrdersIcon />, href: `/orders/${order.id}` },
    ...reversible.map((entry, index): RowMenuItem => ({
      label: `Сторно: ${formatIsoDate(entry.receivedOn)} · ${money(entry.sumReceived)}`,
      icon: <HistoryIcon />,
      isDanger: true,
      hasSeparator: index === 0,
      modal: {
        title: "Сторно запису готівки",
        subtitle: `${formatIsoDate(entry.receivedOn)} · ${money(entry.sumReceived)}`,
        content: <ReverseEntryForm entryId={entry.id} action={actions.reverse} />,
      },
    })),
  ];

  return (
    <RowItem
      id={`order-${order.id}`}
      avatar={<CashIcon className="size-4.5" />}
      title={order.clientName}
      code={order.clientCode}
      lines={[
        `№ ${order.number ?? "—"}${showDate ? ` · ${formatIsoDate(order.orderDate)}` : ""} · ${DELIVERY_METHOD_LABELS[order.deliveryMethod]}${showLocation ? ` · ${order.locationName}` : ""}`,
        <>
          До сплати <b className="font-semibold text-navy">{money(order.amountDue)}</b> · прийнято{" "}
          <b className="font-semibold text-navy">{money(order.receivedSum)}</b>
        </>,
        ...entryLines,
      ]}
      // Залишок червоним з мінусом, одна мітка оплати, «Прийняти оплату» на всю ширину картки (D343).
      end={{
        value:
          remaining > 0 ? (
            <span className="text-red-error">− {money(order.remainingSum)}</span>
          ) : (
            money(order.remainingSum)
          ),
        caption: "лишилось",
      }}
      side={
        <Tag
          variant={order.isPaid || order.paidManually ? "green" : order.isPartial ? "amber" : "red"}
        >
          {paymentLabel(order)}
        </Tag>
      }
      action={
        canAccept ? (
          <ModalButton
            label="Прийняти оплату"
            title="Прийняти оплату готівкою"
            subtitle={`${order.clientName} · № ${order.number ?? "—"}`}
            buttonVariant="fill"
            buttonSize="sm"
            icon={<PlusIcon className="size-4" />}
          >
            <CashEntryForm
              // Без `key` із залишком: інакше після часткової оплати форма створювалась би заново й
              // не встигала закрити вікно (D461). Новий залишок підставиться, коли вікно відкриють знову.
              orderId={order.id}
              remainingSum={order.remainingSum}
              action={actions.record}
            />
          </ModalButton>
        ) : null
      }
      menu={<RowMenu items={menuItems} />}
      below={
        order.paidManually || (canReverse && settled && hasActiveEntries) ? (
          <div className="flex flex-col gap-3">
            {order.paidManually ? (
              <Text variant="muted">
                Власник вручну позначив замовлення оплаченим. Залишок не вважається боргом і не
                входить у «Мало надійти» та «Різницю».
              </Text>
            ) : null}
            {canReverse && settled && hasActiveEntries ? (
              <Text variant="muted">{reversalBlockedHint(order.status)}</Text>
            ) : null}
          </div>
        ) : null
      }
    />
  );
}
