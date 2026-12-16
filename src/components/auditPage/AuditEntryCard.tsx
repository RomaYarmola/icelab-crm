import type { AuditEntryView } from "@/server/audit";
import { formatDateTime, formatTime } from "@/utils/formatDate";
import ButtonLink from "../shared/buttons/ButtonLink";
import DetailList from "../shared/detailList/DetailList";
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

  return (
    <RowItem
      avatar={entry.actorName.slice(0, 1)}
      title={showSubject ? entry.subject : entry.tableLabel}
      href={showSubject ? (entry.href ?? undefined) : undefined}
      lines={[
        entry.summary,
        `${entry.actorName} · ${isGroupedByDay ? formatTime(entry.at) : formatDateTime(entry.at)}`,
        ...(showFirstInline ? [<ChangeText key="first" change={first} />] : []),
      ]}
      side={
        hidden.length > 0 ? (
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
        ) : null
      }
    />
  );
}
