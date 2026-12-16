import type { AuditEntryView } from "@/server/audit";
import { formatDateTime, formatTime } from "@/utils/formatDate";
import Disclosure from "../shared/disclosure/Disclosure";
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
 * зроблено, хто й коли, і перша зміна «було → стало». Решта полів у розкривному блоці.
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
      below={
        hidden.length > 0 ? (
          <Disclosure variant="plain" summary={`Показати поля (${entry.changes.length})`}>
            <ul className="flex flex-col gap-1.5">
              {entry.changes.map((change) => (
                <li key={change.label} className="text-body break-words">
                  <ChangeText change={change} />
                </li>
              ))}
            </ul>
          </Disclosure>
        ) : null
      }
    />
  );
}
