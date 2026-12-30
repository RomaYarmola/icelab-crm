import type { LoadMoreOrdersResult } from "@/app/(app)/orders/actions";
import type { ReactNode } from "react";
import type { OrderListPage, OrderListSummary } from "@/server/orders";
import {
  countActiveFilters,
  emptyOrdersTitle,
  hasActiveSearch,
  type OrderListFilters,
} from "@/utils/orderListParams";
import { INLINE_HINTS, SCREEN_HINTS } from "@/constants/hints";
import Fab from "../shared/buttons/Fab";
import ButtonLink from "../shared/buttons/ButtonLink";
import HeaderAction from "../shared/header/HeaderAction";
import EmptyState from "../shared/emptyState/EmptyState";
import ExportButton from "../shared/export/ExportButton";
import ScreenHint from "../shared/hint/ScreenHint";
import OrdersIcon from "../shared/icons/OrdersIcon";
import ListToolbar from "../shared/search/ListToolbar";
import SearchField from "../shared/search/SearchField";
import DayChips from "./DayChips";
import OrderFilters from "./OrderFilters";
import OrdersList, {
  ORDERS_CONTROLS_ID,
  ORDERS_PHONE_CONTROLS_ID,
  type OrdersBulk,
} from "./OrdersList";
import OrdersSummary from "./OrdersSummary";

interface OrdersPageContentProps {
  page: OrderListPage;
  /** Ряд карток над списком за тими самими фільтрами (D324). */
  summary: OrderListSummary;
  /** Вкладки «Замовлення / Чернетки / Регулярні» (власник і менеджер). */
  tabs?: ReactNode;
  filters: OrderListFilters;
  managers: { id: string; name: string }[];
  /** Локація з вибору в шапці (`undefined`: усі). */
  locationId?: string;
  /** Власник і менеджер створюють замовлення. Кнопка з'являється разом із формою (PR 3). */
  canCreate: boolean;
  /** Є право на експорт у Excel (власник, менеджер, бухгалтер, D92). */
  canExport: boolean;
  loadMore: (query: {
    dateFrom?: string;
    dateTo?: string;
    statuses?: string[];
    managerId?: string;
    deliveryMethod?: string;
    locationId?: string;
    search?: string;
    offset: number;
  }) => Promise<LoadMoreOrdersResult>;
  /** Групова зміна статусу (D299): лише ролям, що мають хоч один груповий крок. */
  bulk?: OrdersBulk;
}

/**
 * Екран «Замовлення»: дні, пошук (клієнт чи номер), фільтри й список частинами. Кнопка «Нове
 * замовлення» є лише там, де є форма створення.
 */
export default function OrdersPageContent({
  page,
  summary,
  tabs,
  filters,
  managers,
  locationId,
  canCreate,
  canExport,
  loadMore,
  bulk,
}: OrdersPageContentProps) {
  const isFiltered = hasActiveSearch(filters);
  return (
    <div className="flex flex-col gap-4">
      {canCreate ? (
        <>
          <Fab href="/orders/new" label="Нове замовлення" />
          <HeaderAction href="/orders/new">Нове замовлення</HeaderAction>
        </>
      ) : null}
      <OrdersSummary summary={summary} day={filters.day} />
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 max-md:flex-1">{tabs}</div>
        <div
          id={ORDERS_CONTROLS_ID}
          className="flex shrink-0 items-center gap-2 empty:hidden max-md:hidden"
        />
      </div>
      <ListToolbar
        phoneAsideId={ORDERS_PHONE_CONTROLS_ID}
        search={
          <SearchField label="Пошук замовлень" placeholder="Клієнт, код, телефон або номер" />
        }
        filters={<OrderFilters managers={managers} activeCount={countActiveFilters(filters)} />}
      >
        <DayChips dateFrom={filters.dateFrom} dateTo={filters.dateTo} />
      </ListToolbar>
      {canExport ? (
        <ExportButton placement="header" list="orders" hint={INLINE_HINTS.exportOrders} />
      ) : null}
      <ScreenHint placement="header" hint={SCREEN_HINTS.orderStatuses} />
      <OrdersList
        // Новий пошук чи фільтр: список починається спочатку, довантажені раніше замовлення зникають.
        key={JSON.stringify([filters, locationId])}
        initialItems={page.items}
        initialHasMore={page.hasMore}
        dayTotals={summary.byDay}
        filters={filters}
        locationId={locationId}
        loadMore={loadMore}
        bulk={bulk}
        empty={
          isFiltered ? (
            <EmptyState
              icon={<OrdersIcon />}
              title="Нічого не знайдено"
              description="Спробуйте інший день, клієнта чи номер або приберіть фільтри."
            />
          ) : (
            <EmptyState
              icon={<OrdersIcon />}
              title={emptyOrdersTitle(filters)}
              description={
                canCreate
                  ? "Створіть замовлення або оберіть інші дати."
                  : "Оберіть інші дати: замовлення з'являться тут."
              }
              action={
                canCreate ? <ButtonLink href="/orders/new">Нове замовлення</ButtonLink> : undefined
              }
            />
          )
        }
      />
    </div>
  );
}
