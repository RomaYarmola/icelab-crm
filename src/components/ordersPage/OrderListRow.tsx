import Link from "next/link";
import { DELIVERY_METHOD_LABELS } from "@/constants/orders";
import type { OrderListItem } from "@/server/order-views";
import { formatMoney, formatNumber } from "@/utils/formatNumber";
import { cn } from "@/utils/cn";
import { formatIsoDate } from "@/utils/isoDate";
import { parseDecimal } from "@/utils/orderMath";
import StatusChip from "../shared/chips/StatusChip";
import Text from "../shared/texts/Text";
import SubTitle from "../shared/titles/SubTitle";
import MoneyReceivedNote from "./MoneyReceivedNote";
import { getCardClassName } from "@/components/shared/cards/cardStyles";
import CheckboxMark from "@/components/shared/customizedInput/CheckboxMark";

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
 * Картка замовлення в списку (D346), як у прототипі: клієнт і код, вага й лід, локація й доставка,
 * статус, номер і сума. Сума й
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
  const meta = [
    DELIVERY_METHOD_LABELS[order.deliveryMethod],
    showDate ? formatIsoDate(order.orderDate) : null,
    order.isScheduled ? "за графіком" : null,
  ].filter(Boolean);
  const number = `№ ${order.number ?? "—"}`;

  // Як `.card` у прототипі (D346): клієнт і код, вага великим числом і лід синім, «Київ · доставка»,
  // під рискою статус ліворуч і «№ · сума» праворуч.
  const body = (
    <>
      <div className="flex min-w-0 items-baseline gap-2">
        <SubTitle className="min-w-0 truncate">{showClient ? order.clientName : number}</SubTitle>
        {showClient ? (
          <span className="shrink-0 text-small font-semibold text-grey-muted">
            {order.clientCode}
          </span>
        ) : null}
      </div>
      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <span className="text-kpi whitespace-nowrap tabular-nums">
          {formatNumber(sold)}
          <small className="ml-1 text-unit font-semibold tracking-normal text-grey-text">кг</small>
        </span>
        {order.iceTypeName ? (
          <span className="text-body font-semibold text-blue">{order.iceTypeName}</span>
        ) : null}
        {toProduce !== sold && toProduce > 0 ? (
          <span className="text-small font-semibold text-status-in-production-text">
            виготовити {formatNumber(toProduce)} кг
          </span>
        ) : null}
      </div>
      <Text variant="muted" className="truncate">
        <b className="font-semibold text-navy">{order.locationName}</b>
        {meta.length > 0 ? ` · ${meta.join(" · ")}` : ""}
      </Text>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5 border-t border-grey-border pt-3">
        <StatusChip status={order.status} deliveryMethod={order.deliveryMethod} />
        {order.moneyReceived && order.total !== undefined ? (
          <MoneyReceivedNote received={order.moneyReceived} total={order.total} />
        ) : null}
        <span className="ml-auto text-caption whitespace-nowrap text-grey-muted tabular-nums">
          {showClient ? `${number}` : ""}
          {showClient && order.total !== undefined ? " · " : ""}
          {order.total !== undefined ? formatMoney(parseDecimal(order.total)) : ""}
        </span>
      </div>
    </>
  );

  if (selection) {
    return (
      <li>
        <label
          className={getCardClassName({
            interactive: !selection.disabled,
            tone: selection.checked ? "selected" : "default",
            className: cn("flex items-start gap-3", selection.disabled && "opacity-60"),
          })}
        >
          <CheckboxMark
            checked={selection.checked}
            disabled={selection.disabled}
            onChange={selection.onChange}
            aria-label={`Обрати замовлення № ${order.number ?? "—"}, ${order.clientName}`}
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
        className={getCardClassName({ interactive: true, className: "flex flex-col gap-1.5" })}
      >
        {body}
      </Link>
    </li>
  );
}
