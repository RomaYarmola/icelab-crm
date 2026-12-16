import type { Metadata } from "next";
import { loadMoreOrdersAction, transitionOrdersAction } from "@/app/(app)/orders/actions";
import OrdersPageContent from "@/components/ordersPage/OrdersPageContent";
import RememberList from "@/components/shared/links/RememberList";
import { getDb } from "@/db/client";
import { requireUser } from "@/server/auth";
import { getClientFormOptions } from "@/server/client-options";
import { getLocationFilter } from "@/server/location-filter";
import { bulkTargetsFor, canBulkChange } from "@/server/order-rules";
import { listOrders, summarizeOrders } from "@/server/orders";
import { can } from "@/server/permissions";
import OrdersTabs from "@/components/draftsPage/OrdersTabs";
import { countIntakeDrafts } from "@/server/intake/drafts";
import { parseOrderListParams } from "@/utils/orderListParams";
import { todayIso } from "@/utils/isoDate";

export const metadata: Metadata = { title: "Замовлення" };

// Групова зміна статусу (D299) робить до 50 переходів підряд, кожен у своїй транзакції. Для серверних
// дій ліміт часу задає сторінка, де їх викликають; стандартних секунд на таку чергу може не вистачити.
export const maxDuration = 60;

/**
 * Список замовлень: день, фільтри й пошук беремо з адреси сторінки. Локація з вибору в шапці
 * звужує список (роль з локацією бачить лише свою: це робить сам `listOrders`). Доступ до розділу
 * закриває layout.
 */
export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const filters = parseOrderListParams(await searchParams, todayIso());
  const user = await requireUser();
  const locationFilter = await getLocationFilter();
  const db = getDb();
  const locationId = locationFilter.selectedId ?? undefined;

  const isOffice = user.role === "owner" || user.role === "manager";
  const query = {
    dateFrom: filters.dateFrom || undefined,
    dateTo: filters.dateTo || undefined,
    statuses: filters.status ? [filters.status as never] : undefined,
    managerId: filters.managerId || undefined,
    deliveryMethod: filters.deliveryMethod || undefined,
    locationId,
    search: filters.search || undefined,
  };
  const [page, summary, options, draftsCount] = await Promise.all([
    listOrders(db, user, query),
    summarizeOrders(db, user, query),
    getClientFormOptions(db, user),
    isOffice ? countIntakeDrafts(db, user) : Promise.resolve(0),
  ]);

  return (
    <div className="flex flex-col gap-4">
      <RememberList list="orders" />
      <OrdersPageContent
        page={page}
        summary={summary}
        tabs={
          isOffice ? (
            <OrdersTabs active="orders" draftsCount={draftsCount} ordersCount={summary.orders} />
          ) : null
        }
        filters={filters}
        managers={options.managers}
        locationId={locationId}
        // Створюють власник і менеджер (D58); решта бачить список без кнопки.
        canCreate={
          can(user.role, "orders", "write") && (user.role === "owner" || user.role === "manager")
        }
        canExport={can(user.role, "excel_export", "write")}
        loadMore={loadMoreOrdersAction}
        // Одним рухом кілька замовлень на наступний крок (D299): кнопка лише там, де є що міняти.
        bulk={
          canBulkChange(user.role)
            ? { targets: bulkTargetsFor(user.role), action: transitionOrdersAction }
            : undefined
        }
      />
    </div>
  );
}
