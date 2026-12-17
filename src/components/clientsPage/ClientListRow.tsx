import type { ClientListItem } from "@/server/client-views";
import { getInitial } from "@/utils/initials";
import { formatPhone } from "@/utils/phone";
import { todayIso } from "@/utils/isoDate";
import { dayLabel, formatKgPlain } from "@/utils/productionView";
import Tag from "../shared/chips/Tag";
import RowItem from "../shared/rowList/RowItem";

/** Рядок списку клієнтів (D318): назва з кодом, статус, менеджер і основний телефон. Веде на картку. */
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
  const tags = [
    client.isOneTime ? <Tag key="once">Разовий</Tag> : null,
    client.isDeleted ? (
      <Tag key="deleted" variant="red">
        Видалено
      </Tag>
    ) : null,
  ].filter(Boolean);

  return (
    <RowItem
      href={`/clients/${client.id}`}
      avatar={getInitial(client.name)}
      title={client.name}
      code={client.code}
      lines={details ? [details] : []}
      // Праворуч обсяг за 30 днів і коли востаннє, як у прототипі (D329).
      end={
        client.kgLast30 != null
          ? {
              value: `${formatKgPlain(client.kgLast30)} кг`,
              caption: `за 30 днів${client.lastOrderDate ? ` · ${dayLabel(client.lastOrderDate, todayIso()).toLowerCase()}` : ""}`,
            }
          : undefined
      }
      side={tags.length > 0 ? tags : null}
      isMuted={client.isDeleted}
    />
  );
}

function formatPhoneOrNull(phone: string | null) {
  return phone ? formatPhone(phone) : null;
}
