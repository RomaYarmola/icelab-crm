"use client";

import { Fragment, ReactNode, useState, useTransition } from "react";
import type { LoadMoreAuditResult } from "@/app/(app)/audit/actions";
import type { AuditEntryView } from "@/server/audit";
import { type AuditListFilters, toAuditQuery } from "@/utils/auditParams";
import LoadMoreButton from "../shared/buttons/LoadMoreButton";
import Notification from "../shared/notification/Notification";
import RowGroupHeader from "../shared/rowList/RowGroupHeader";
import RowList from "../shared/rowList/RowList";
import { formatLongDate } from "@/utils/formatDate";
import { addDays, todayIso } from "@/utils/isoDate";
import AuditEntryCard from "./AuditEntryCard";

interface AuditListProps {
  initialItems: AuditEntryView[];
  initialHasMore: boolean;
  /** Фільтри, з якими сторінка отримала перші записи: далі довантажуємо з тими самими. */
  filters: AuditListFilters;
  loadMore: (
    query: ReturnType<typeof toAuditQuery> & { offset: number },
  ) => Promise<LoadMoreAuditResult>;
  /** Куди поставити перемикач вигляду (id елемента в рядку фільтрів). */
  switchSlotId?: string;
  /** Що показати, коли записів немає. */
  empty: ReactNode;
}

/** Записи по днях (D319), як у прототипі: «Сьогодні, 16 грудня», далі записи цього дня. */
function groupByDay(entries: AuditEntryView[]) {
  const today = todayIso();
  const groups: { day: string; title: string; entries: AuditEntryView[] }[] = [];
  for (const entry of entries) {
    const day = todayIso(new Date(entry.at));
    let group = groups.at(-1);
    if (group?.day !== day) {
      const prefix = day === today ? "Сьогодні, " : day === addDays(today, -1) ? "Вчора, " : "";
      group = { day, title: `${prefix}${formatLongDate(entry.at)}`, entries: [] };
      groups.push(group);
    }
    group.entries.push(entry);
  }
  return groups;
}

/**
 * Журнал частинами (по 30): перші записи приходять зі сторінки, решта довантажується кнопкою «Показати
 * ще». Сторінка ставить `key` за фільтрами, тож при новому пошуку список починається спочатку.
 */
export default function AuditList({
  initialItems,
  initialHasMore,
  filters,
  loadMore,
  switchSlotId,
  empty,
}: AuditListProps) {
  const [items, setItems] = useState(initialItems);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (items.length === 0) return <>{empty}</>;

  function showMore() {
    setError(null);
    startTransition(async () => {
      const result = await loadMore({ ...toAuditQuery(filters), offset: items.length });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      // Між запитами з'явились нові записи й зсунули список: однакових не дублюємо.
      setItems((current) => {
        const seen = new Set(current.map((item) => item.id));
        return [...current, ...result.page.items.filter((item) => !seen.has(item.id))];
      });
      setHasMore(result.page.hasMore);
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <RowList label="Журнал змін" storageKey="journal" switchSlotId={switchSlotId}>
        {groupByDay(items).map((group) => (
          <Fragment key={group.day}>
            <RowGroupHeader title={group.title} summary={group.entries.length} />
            {group.entries.map((entry) => (
              <AuditEntryCard key={entry.id} entry={entry} showSubject isGroupedByDay />
            ))}
          </Fragment>
        ))}
      </RowList>
      {error ? <Notification variant="error">{error}</Notification> : null}
      {hasMore ? <LoadMoreButton onClick={showMore} isLoading={isPending} /> : null}
    </div>
  );
}
