import type { Metadata } from "next";
import AnalyticsBreakdown from "@/components/analyticsPage/AnalyticsBreakdown";
import AnalyticsContent from "@/components/analyticsPage/AnalyticsContent";
import AnalyticsShell from "@/components/analyticsPage/AnalyticsShell";
import BoxesContent from "@/components/analyticsPage/BoxesContent";
import DeliveryContent from "@/components/analyticsPage/DeliveryContent";
import PlanFactSection from "@/components/analyticsPage/PlanFactSection";
import InactiveContent from "@/components/analyticsPage/InactiveContent";
import RemindersContent from "@/components/analyticsPage/RemindersContent";
import { getDb } from "@/db/client";
import { getAnalytics } from "@/server/analytics";
import { getBoxAnalytics, getDeliveryAnalytics } from "@/server/analytics-sales";
import { listInactiveClients, loadInactiveDays } from "@/server/inactive";
import { getLocationFilter } from "@/server/location-filter";
import { requirePageUser } from "@/server/page-access";
import { getPlanFact } from "@/server/sales-plan";
import { listReminders, loadBoxReminderDays, loadReturnReminderDays } from "@/server/reminders";
import { can, seesOwnClientsOnly } from "@/server/permissions";
import { parseAnalyticsParams, parseAnalyticsTab } from "@/utils/analyticsParams";
import { todayIso } from "@/utils/isoDate";
import {
  dismissReminderAction,
  markOneTimeAction,
  saveBoxDaysAction,
  saveReturnDaysAction,
  saveInactiveDaysAction,
  saveSalesPlanAction,
} from "./actions";

export const metadata: Metadata = { title: "Аналітика" };

/**
 * Аналітика (B14, ТЗ 6.11): вкладки «Панель», «Звіти», «Бокси», «Доставки», «Давно не замовляли»,
 * «Нагадування». Вкладка й період в адресі, локація з перемикача над панеллю (D350; той самий вибір,
 * що в шапці інших розділів). Список «Давно не замовляли» від них не залежить.
 */
export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePageUser("analytics");
  const raw = await searchParams;
  const tab = parseAnalyticsTab(raw.tab);
  const period = parseAnalyticsParams(raw, todayIso());
  const location = await getLocationFilter();
  const db = getDb();
  const query = { ...period, locationId: location.selectedId };
  const myReminders = await listReminders(db, user);
  return (
    <AnalyticsShell
      tab={tab}
      from={period.from}
      to={period.to}
      current={todayIso().slice(0, 7)}
      location={
        location.isSelectable
          ? { options: location.options, selectedId: location.selectedId }
          : null
      }
      reminderCount={myReminders.length}
    >
      {tab === "reminders" ? (
        <RemindersContent
          reminders={myReminders}
          boxDays={await loadBoxReminderDays(db)}
          boxDaysAction={can(user.role, "migration_settings", "write") ? saveBoxDaysAction : null}
          returnDays={await loadReturnReminderDays(db)}
          returnDaysAction={
            can(user.role, "migration_settings", "write") ? saveReturnDaysAction : null
          }
          dismissAction={dismissReminderAction}
        />
      ) : tab === "inactive" ? (
        <InactiveContent
          clients={await listInactiveClients(db, user)}
          generalDays={await loadInactiveDays(db)}
          ownOnly={seesOwnClientsOnly(user)}
          canMark={can(user.role, "clients", "write")}
          thresholdAction={
            can(user.role, "migration_settings", "write") ? saveInactiveDaysAction : null
          }
          markAction={markOneTimeAction}
        />
      ) : tab === "boxes" ? (
        <BoxesContent data={await getBoxAnalytics(db, user, query)} />
      ) : tab === "delivery" ? (
        <DeliveryContent data={await getDeliveryAnalytics(db, user, query)} />
      ) : tab === "reports" ? (
        <AnalyticsContent data={await getAnalytics(db, user, query)} />
      ) : (
        // Панель як у прототипі (D350): картки року, графік, таблиця й три картки внизу.
        <div className="flex flex-col gap-6">
          <PlanFactSection
            data={await getPlanFact(db, user, {
              year: Number(period.to.slice(0, 4)),
              locationId: location.selectedId,
            })}
            today={todayIso()}
            locationLabel={location.label}
            saveAction={can(user.role, "migration_settings", "write") ? saveSalesPlanAction : null}
          />
          <AnalyticsBreakdown data={await getAnalytics(db, user, query)} />
        </div>
      )}
    </AnalyticsShell>
  );
}
