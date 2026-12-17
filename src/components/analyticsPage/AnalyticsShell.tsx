import type { ReactNode } from "react";
import { setLocationAction } from "@/app/(app)/location-actions";
import { ANALYTICS_PARAMS, type AnalyticsTab } from "@/utils/analyticsParams";
import ExportButton from "../shared/export/ExportButton";
import TabLinks from "../shared/tabs/TabLinks";
import AnalyticsFilters from "./AnalyticsFilters";
import AnalyticsLocationSwitch from "./AnalyticsLocationSwitch";

const TABS: { id: AnalyticsTab; label: string }[] = [
  { id: "panel", label: "Панель" },
  { id: "reports", label: "Звіти" },
  { id: "boxes", label: "Бокси" },
  { id: "delivery", label: "Доставки" },
  { id: "inactive", label: "Давно не замовляли" },
  { id: "reminders", label: "Нагадування" },
];

/**
 * Каркас аналітики: вкладки, під ними перемикач локацій і період (D350), як у прототипі. Період
 * переходить між вкладками.
 */
export default function AnalyticsShell({
  tab,
  from,
  to,
  current,
  location,
  reminderCount = 0,
  children,
}: {
  tab: AnalyticsTab;
  from: string;
  to: string;
  /** Поточний місяць «2026-12»: останній у списках періоду. */
  current: string;
  /** Локації для перемикача; `null` у ролі з власною локацією (вибору немає). */
  location: { options: { id: string; name: string }[]; selectedId: string | null } | null;
  /** Скільки актуальних нагадувань у користувача: число в назві вкладки. */
  reminderCount?: number;
  children: ReactNode;
}) {
  const href = (id: AnalyticsTab) =>
    `/analytics?${new URLSearchParams({
      [ANALYTICS_PARAMS.tab]: id,
      [ANALYTICS_PARAMS.from]: from,
      [ANALYTICS_PARAMS.to]: to,
    })}`;
  return (
    <div className="flex flex-col gap-6">
      <TabLinks
        label="Розділи аналітики"
        activeId={tab}
        items={TABS.map((item) => ({
          ...item,
          label:
            item.id === "reminders" && reminderCount > 0
              ? `${item.label} · ${reminderCount}`
              : item.label,
          href: href(item.id),
        }))}
      />
      {tab === "inactive" || tab === "reminders" ? null : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {location && location.options.length > 1 ? (
            <AnalyticsLocationSwitch
              options={location.options}
              selectedId={location.selectedId}
              action={setLocationAction}
            />
          ) : (
            <span />
          )}
          <AnalyticsFilters key={`${from}-${to}`} from={from} to={to} current={current} />
        </div>
      )}
      {tab === "reminders" ? null : (
        <ExportButton
          placement="header"
          list="analytics"
          hint="Файл Excel з тим, що на цій вкладці."
        >
          Експорт у Excel
        </ExportButton>
      )}
      {children}
    </div>
  );
}
