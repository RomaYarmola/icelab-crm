import type { ClientListItem } from "@/server/client-views";
import { formatMoney } from "@/utils/formatNumber";
import { getInitial } from "@/utils/initials";
import { parseDecimal } from "@/utils/orderMath";
import { formatPhone } from "@/utils/phone";
import { todayIso } from "@/utils/isoDate";
import { dayLabel, formatKgPlain } from "@/utils/productionView";
import Tag, { type TagVariant } from "../shared/chips/Tag";
import RowItem from "../shared/rowList/RowItem";

/** Колір мітки статусу в картці (D349), як у прототипі: активний зелений, пауза сіра, решта жовта. */
function statusVariant(code: string | null | undefined): TagVariant {
  if (code === "active") return "green";
  if (code === "paused" || code === "irrelevant") return "neutral";
  return "amber";
}

/**
 * Клієнт у списку (D318, D329, D349), як у прототипі. Рядок: назва з кодом, статус, менеджер і
 * телефон, праворуч кг за 30 днів і ціна за кг. Картка: ціна великим числом із видом льоду, під
 * рискою статус міткою ліворуч і «кг / 30 дн.» праворуч. Веде на картку клієнта.
 */
export default function ClientListRow({ client }: { client: ClientListItem }) {
  const phone = formatPhoneOrNull(client.primaryPhone);
  const text = [client.statusName, client.managerName].filter(Boolean).join(" · ");
  // Номер не розриваємо посередині: на телефоні він переходить на новий рядок цілим (D340).
  const details =
    text || phone ? (
      <>
        {text}
        {text && phone ? " · " : null}
        {phone ? <span className="whitespace-nowrap">{phone}</span> : null}
      </>
    ) : null;
  const price = client.price ? formatMoney(parseDecimal(client.price.pricePerKg)) : null;
  const kg = client.kgLast30 != null ? formatKgPlain(client.kgLast30) : null;
  const lastOrder = client.lastOrderDate
    ? dayLabel(client.lastOrderDate, todayIso()).toLowerCase()
    : null;
  const tags = [
    client.isOneTime ? <Tag key="once">Разовий</Tag> : null,
    client.isDeleted ? (
      <Tag key="deleted" variant="red">
        Видалено
      </Tag>
    ) : null,
  ].filter(Boolean);
  // Лише в рядку списку або лише в картці (на телефоні завжди картка).
  const listOnly = "hidden md:group-data-[view=list]/rows:flex";
  const cardOnly = "md:group-data-[view=list]/rows:hidden";

  return (
    <RowItem
      href={`/clients/${client.id}`}
      avatar={getInitial(client.name)}
      title={client.name}
      code={client.code}
      lines={details ? [details] : []}
      headline={
        price && client.price ? (
          <>
            <span className="text-kpi whitespace-nowrap tabular-nums">
              {price}
              <small className="ml-1 text-unit font-semibold tracking-normal text-grey-text">
                /кг
              </small>
            </span>
            <span className="text-body font-semibold text-blue">{client.price.iceTypeName}</span>
          </>
        ) : null
      }
      end={price ? { value: price, caption: "за кг" } : undefined}
      isEndListOnly
      side={
        <>
          {client.statusName ? (
            <span className={cardOnly}>
              <Tag variant={statusVariant(client.statusCode)}>{client.statusName}</Tag>
            </span>
          ) : null}
          {tags}
          {kg != null ? (
            <>
              {/* Рядок списку: обсяг стовпчиком перед ціною, як у прототипі. */}
              <span className={`${listOnly} min-w-32 flex-col items-end`}>
                <span className="font-bold whitespace-nowrap text-navy tabular-nums">{kg} кг</span>
                <span className="text-small text-grey-muted">
                  за 30 днів{lastOrder ? ` · ${lastOrder}` : ""}
                </span>
              </span>
              {/* Картка: дрібно праворуч під рискою. */}
              <span
                className={`${cardOnly} ml-auto text-caption whitespace-nowrap text-grey-muted tabular-nums`}
              >
                {kg} кг / 30 дн.
              </span>
            </>
          ) : null}
        </>
      }
      isMuted={client.isDeleted}
    />
  );
}

function formatPhoneOrNull(phone: string | null) {
  return phone ? formatPhone(phone) : null;
}
