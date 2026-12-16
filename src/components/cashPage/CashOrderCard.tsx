import { DELIVERY_METHOD_LABELS } from "@/constants/orders";
import type { CashOrderView } from "@/server/cash";
import { CASH_RECEIVING_STATUSES, reversalBlockedHint } from "@/server/cash-rules";
import { formatMoney } from "@/utils/formatNumber";
import { formatIsoDate } from "@/utils/isoDate";
import { parseDecimal } from "@/utils/orderMath";
import StatusChip from "../shared/chips/StatusChip";
import Tag from "../shared/chips/Tag";
import Text from "../shared/texts/Text";
import ModalButton from "../shared/modal/ModalButton";
import CashIcon from "../shared/icons/CashIcon";
import PlusIcon from "../shared/icons/PlusIcon";
import RowItem from "../shared/rowList/RowItem";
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

  const entries =
    order.entries.length > 0 ? (
      <ul className="flex flex-col gap-1" aria-label="Записи готівки">
        {order.entries.map((entry) => (
          <li key={entry.id} className="flex flex-col gap-1">
            <Text as="span" variant="muted">
              {formatIsoDate(entry.receivedOn)} · {entry.receivedBy}
              {entry.enteredVia === "driver_bot" ? " (через бот)" : ""} ·{" "}
              <span className={entry.isReversed ? "line-through" : "font-semibold text-navy"}>
                {money(entry.sumReceived)}
              </span>
              {entry.note ? ` · ${entry.note}` : ""}
            </Text>
            {entry.isReversed ? (
              <Text variant="error">Сторновано: {entry.reversalReason}</Text>
            ) : null}
            {canReverse && !entry.isReversed && !settled ? (
              <ReverseEntryForm entryId={entry.id} action={actions.reverse} />
            ) : null}
          </li>
        ))}
      </ul>
    ) : null;

  return (
    <RowItem
      id={`order-${order.id}`}
      avatar={<CashIcon className="size-4.5" />}
      title={order.clientName}
      code={order.clientCode}
      lines={[
        `№ ${order.number ?? "—"} · ${DELIVERY_METHOD_LABELS[order.deliveryMethod]}${showLocation ? ` · ${order.locationName}` : ""}`,
        <>
          До сплати <b className="font-semibold text-navy">{money(order.amountDue)}</b> · прийнято{" "}
          <b className="font-semibold text-navy">{money(order.receivedSum)}</b>
        </>,
      ]}
      // Залишок червоним з мінусом і «Прийняти оплату» праворуч у рядку, як у прототипі (D327).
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
        <>
          <StatusChip status={order.status} />
          <Tag
            variant={
              order.isPaid || order.paidManually ? "green" : order.isPartial ? "amber" : "red"
            }
          >
            {paymentLabel(order)}
          </Tag>
          {canAccept ? (
            <ModalButton
              label="Прийняти оплату"
              title="Прийняти оплату готівкою"
              subtitle={`${order.clientName} · № ${order.number ?? "—"}`}
              buttonVariant="fill"
              buttonSize="sm"
              icon={<PlusIcon className="size-4" />}
            >
              <CashEntryForm
                // Після запису форма оновлюється: сума за замовчуванням дорівнює новому залишку.
                key={`${order.id}-${order.remainingSum}`}
                orderId={order.id}
                remainingSum={order.remainingSum}
                action={actions.record}
              />
            </ModalButton>
          ) : null}
        </>
      }
      below={
        entries || order.paidManually || (canReverse && settled && hasActiveEntries) ? (
          <div className="flex flex-col gap-3">
            {order.paidManually ? (
              <Text variant="muted">
                Власник вручну позначив замовлення оплаченим. Залишок не вважається боргом і не
                входить у «Мало надійти» та «Різницю».
              </Text>
            ) : null}
            {entries}
            {canReverse && settled && hasActiveEntries ? (
              <Text variant="muted">{reversalBlockedHint(order.status)}</Text>
            ) : null}
          </div>
        ) : null
      }
    />
  );
}
