import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  changeScheduleDaysAction,
  deleteScheduleAction,
  setSchedulePausedAction,
} from "@/app/(app)/orders/schedule-actions";
import OrdersTabs from "@/components/draftsPage/OrdersTabs";
import SchedulesContent from "@/components/ordersPage/SchedulesContent";
import { getDb } from "@/db/client";
import { requireUser } from "@/server/auth";
import { countIntakeDrafts } from "@/server/intake/drafts";
import { getLocationFilter } from "@/server/location-filter";
import { listSchedules } from "@/server/order-schedules";
import { todayIso } from "@/utils/isoDate";

export const metadata: Metadata = { title: "Регулярні замовлення" };

/**
 * Графіки повторюваних замовлень (D292): власник і менеджер; локація з вибору в шапці звужує
 * список. Доступ до розділу замовлень закриває layout.
 */
export default async function SchedulesPage() {
  const user = await requireUser();
  if (user.role !== "owner" && user.role !== "manager") redirect("/orders");
  const location = await getLocationFilter();
  const db = getDb();
  const [items, draftsCount] = await Promise.all([
    listSchedules(db, user, { locationId: location.selectedId ?? undefined }),
    countIntakeDrafts(db, user),
  ]);

  return (
    <div className="flex flex-col gap-4">
      <OrdersTabs active="schedules" draftsCount={draftsCount} />
      <SchedulesContent
        items={items}
        today={todayIso()}
        actions={{
          changeDays: changeScheduleDaysAction,
          setPaused: setSchedulePausedAction,
          remove: deleteScheduleAction,
        }}
      />
    </div>
  );
}
