import Link from "next/link";
import { DELIVERY_METHOD_LABELS } from "@/constants/orders";
import type { OrderListItem } from "@/server/order-views";
import { formatKg, formatMoney, formatNumber } from "@/utils/formatNumber";
import { cn } from "@/utils/cn";
import { formatIsoDate } from "@/utils/isoDate";
import { parseDecimal } from "@/utils/orderMath";
import StatusChip from "../shared/chips/StatusChip";
import Tag from "../shared/chips/Tag";
import Text from "../shared/texts/Text";
import SubTitle from "../shared/titles/SubTitle";
import MoneyReceivedNote from "./MoneyReceivedNote";

interface OrderListRowProps {
  order: OrderListItem;
  /** Показувати дату виконання (коли список охоплює кілька днів). */
  showDate: boolean;
  /** Показувати клієнта; у картці клієнта він і так відомий, тоді заголовок це номер замовлення. */
  showClient?: boolean;
  /**
   * Режим вибору (D299): замість переходу на картку рядок стає прапорцем. `disabled`: це
   * замовлення групою не змінити (статус чи роль не дозволяють).
   */
  selection?: { checked: boolean; disabled: boolean; onChange: () => void };
}

/**
 * Рядок списку замовлень: клієнт, номер і код, статус, скільки й чого, спосіб доставки. Сума й
 * «гроші отримано» (D295) лише у тих, хто бачить гроші (старший локації їх не отримує).
 * «Виготовити» показуємо, якщо воно відрізняється від проданого. Веде на картку замовлення.
 */
export default function OrderListRow({
  order,
  showDate,
  showClient = true,
  selection,
}: OrderListRowProps) {
  const sold = parseDecimal(order.kgSold);
  const toProduce = parseDecimal(order.kgToProduce);
  const amounts =
    toProduce !== sold && toProduce > 0
      ? `${formatKg(sold)}, виготовити ${formatNumber(toProduce)} кг`
      : formatKg(sold);
  const details = [
    order.iceTypeName,
    DELIVERY_METHOD_LABELS[order.deliveryMethod],
    order.locationName,
    showDate ? formatIsoDate(order.orderDate) : null,
    order.isScheduled ? "за графіком" : null,
  ].filter(Boolean);

  const body = (
    <>
      {showClient ? (
        <>
          <div className="flex items-start justify-between gap-3">
            <SubTitle className="min-w-0 break-words">{order.clientName}</SubTitle>
            <Tag className="shrink-0">{order.clientCode}</Tag>
          </div>
          <Text variant="muted">№ {order.number ?? "—"}</Text>
        </>
      ) : (
        <SubTitle>№ {order.number ?? "—"}</SubTitle>
      )}
      <div className="flex items-center justify-between gap-2">
        <Text>{amounts}</Text>
        {order.total !== undefined ? (
          <Text variant="lead" className="font-bold whitespace-nowrap">
            {formatMoney(parseDecimal(order.total))}
          </Text>
        ) : null}
      </div>
      <Text variant="muted">{details.join(" · ")}</Text>
      <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
        <StatusChip status={order.status} />
        {order.moneyReceived && order.total !== undefined ? (
          <MoneyReceivedNote received={order.moneyReceived} total={order.total} />
        ) : null}
      </div>
    </>
  );

  if (selection) {
    return (
      <li>
        <label
          className={cn(
            "flex items-start gap-3 rounded-card border bg-grey-light p-4 transition",
            selection.checked ? "border-navy" : "border-grey-border",
            selection.disabled ? "opacity-60" : "cursor-pointer lg:hover:border-grey-field",
          )}
        >
          <input
            type="checkbox"
            checked={selection.checked}
            disabled={selection.disabled}
            onChange={selection.onChange}
            aria-label={`Обрати замовлення № ${order.number ?? "—"}, ${order.clientName}`}
            className="mt-0.5 size-6 shrink-0 accent-navy"
          />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">{body}</div>
        </label>
      </li>
    );
  }

  return (
    <li>
      <Link
        href={`/orders/${order.id}`}
        className="flex flex-col gap-1.5 rounded-card border border-grey-border bg-grey-light p-4 transition active:scale-[98%] lg:hover:border-grey-field"
      >
        {body}
      </Link>
    </li>
  );
}
