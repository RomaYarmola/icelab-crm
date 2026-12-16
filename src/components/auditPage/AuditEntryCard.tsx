import type { AuditEntryView } from "@/server/audit";
import type { AuditSection } from "@/server/audit-labels";
import { formatDateTime, formatTime } from "@/utils/formatDate";
import ButtonLink from "../shared/buttons/ButtonLink";
import Tag, { type TagVariant } from "../shared/chips/Tag";
import DetailList from "../shared/detailList/DetailList";
import BoxIcon from "../shared/icons/BoxIcon";
import CashIcon from "../shared/icons/CashIcon";
import ClientsIcon from "../shared/icons/ClientsIcon";
import DownloadIcon from "../shared/icons/DownloadIcon";
import FinanceIcon from "../shared/icons/FinanceIcon";
import HistoryIcon from "../shared/icons/HistoryIcon";
import OrdersIcon from "../shared/icons/OrdersIcon";
import ParcelIcon from "../shared/icons/ParcelIcon";
import PaymentsIcon from "../shared/icons/PaymentsIcon";
import PriceIcon from "../shared/icons/PriceIcon";
import SettingsIcon from "../shared/icons/SettingsIcon";
import UsersIcon from "../shared/icons/UsersIcon";
import ModalButton from "../shared/modal/ModalButton";
import RowItem from "../shared/rowList/RowItem";

interface AuditEntryCardProps {
  entry: AuditEntryView;
  /**
   * Показувати, про що запис («Замовлення № 3472 · Кафе»): на екрані журналу так, а на картці
   * замовлення чи клієнта це зайве, там лише вид запису («Позиція замовлення»).
   */
  showSubject: boolean;
  /** Журнал по днях: дата вже в заголовку дня, у рядку лише час. */
  isGroupedByDay?: boolean;
}

type AuditChange = AuditEntryView["changes"][number];

/** Значок розділу в кружечку ліворуч, як у прототипі (D334): ті самі значки, що в меню. */
const SECTION_ICONS: Record<AuditSection, typeof HistoryIcon> = {
  orders: OrdersIcon,
  clients: ClientsIcon,
  cash: CashIcon,
  prices: PriceIcon,
  users: UsersIcon,
  settings: SettingsIcon,
  exports: DownloadIcon,
  boxes: BoxIcon,
  np: ParcelIcon,
  payments: PaymentsIcon,
  finance: FinanceIcon,
};

/** Мітка дії праворуч: «Створено», «Змінено», «Видалено». */
const ACTION_TAGS: Record<AuditEntryView["action"], { label: string; variant: TagVariant }> = {
  insert: { label: "Створено", variant: "green" },
  update: { label: "Змінено", variant: "blue" },
  delete: { label: "Видалено", variant: "red" },
};

/** Значення зміни для панелі: «Чернетка → Підтверджено» або одне значення. */
function ChangeValue({ change }: { change: AuditChange }) {
  if (change.before !== null && change.after !== null) {
    return (
      <span className="break-words">
        <span className="text-grey-text line-through">{change.before}</span> →{" "}
        <span className="font-semibold text-navy">{change.after}</span>
      </span>
    );
  }
  return (
    <span className="font-semibold break-words text-navy">{change.after ?? change.before}</span>
  );
}

/** Одна зміна: «Статус: Чернетка → Підтверджено», або значення, коли поле створено чи видалено. */
function ChangeText({ change }: { change: AuditChange }) {
  return (
    <>
      <span className="text-grey-text">{change.label}:</span>{" "}
      {change.before !== null && change.after !== null ? (
        <>
          <span className="text-grey-text">{change.before}</span> →{" "}
          <span className="font-semibold text-navy">{change.after}</span>
        </>
      ) : (
        <span className="font-semibold text-navy">{change.after ?? change.before}</span>
      )}
    </>
  );
}

/**
 * Один запис журналу (D89–D90, D318) рядком, як у прототипі: про що запис (рядок веде туди), що
 * зроблено, хто й коли, і перша зміна «було → стало». Усі поля «було → стало» в бічній панелі
 * (D320), як у прототипі.
 */
export default function AuditEntryCard({
  entry,
  showSubject,
  isGroupedByDay = false,
}: AuditEntryCardProps) {
  const [first, ...rest] = entry.changes;
  const showFirstInline = entry.action === "update" && first !== undefined;
  const hidden = showFirstInline ? rest : entry.changes;
  const SectionIcon = entry.section ? SECTION_ICONS[entry.section] : HistoryIcon;
  const actionTag = ACTION_TAGS[entry.action];

  return (
    <RowItem
      avatar={<SectionIcon className="size-5" />}
      title={showSubject ? entry.subject : entry.tableLabel}
      href={showSubject ? (entry.href ?? undefined) : undefined}
      // Хто й коли, далі перша зміна «було → стало», як у прототипі (D334); без неї речення про дію.
      lines={[
        <span key="who">
          <span className="font-semibold text-navy">{entry.actorName}</span>
          {` · ${isGroupedByDay ? formatTime(entry.at) : formatDateTime(entry.at)}`}
        </span>,
        showFirstInline ? <ChangeText key="first" change={first} /> : entry.summary,
      ]}
      side={
        <>
          {actionTag ? <Tag variant={actionTag.variant}>{actionTag.label}</Tag> : null}
          {entry.sectionLabel ? <Tag variant="neutral">{entry.sectionLabel}</Tag> : null}
          {hidden.length > 0 ? (
            <ModalButton
              label={`Усі зміни (${entry.changes.length})`}
              title={`${entry.summary}: ${showSubject ? entry.subject : entry.tableLabel}`}
              subtitle={`${entry.actorName} · ${formatDateTime(entry.at)}`}
              variant="side"
              buttonVariant="ghost"
              buttonSize="sm"
            >
              <div className="flex flex-col gap-4">
                <DetailList
                  items={entry.changes.map((change) => ({
                    label: change.label,
                    value: <ChangeValue change={change} />,
                  }))}
                />
                {entry.href ? (
                  <ButtonLink href={entry.href} variant="outline" className="self-start">
                    Відкрити
                  </ButtonLink>
                ) : null}
              </div>
            </ModalButton>
          ) : null}
        </>
      }
    />
  );
}
