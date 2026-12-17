import type { LoadMoreResult } from "@/app/(app)/clients/actions";
import type { ClientListPage } from "@/server/clients";
import type { ClientFormOptions } from "@/server/client-options";
import {
  type ClientListFilters,
  countActiveFilters,
  hasActiveSearch,
} from "@/utils/clientListParams";
import { INLINE_HINTS } from "@/constants/hints";
import Fab from "../shared/buttons/Fab";
import ButtonLink from "../shared/buttons/ButtonLink";
import HeaderAction from "../shared/header/HeaderAction";
import EmptyState from "../shared/emptyState/EmptyState";
import ExportButton from "../shared/export/ExportButton";
import ClientsIcon from "../shared/icons/ClientsIcon";
import ListToolbar from "../shared/search/ListToolbar";
import SearchField from "../shared/search/SearchField";
import ClientFilters from "./ClientFilters";
import ClientsList from "./ClientsList";
import { CLIENTS_CONTROLS_ID } from "./clientsControls";

interface ClientsPageContentProps {
  page: ClientListPage;
  filters: ClientListFilters;
  /** Локація з шапки: інша локація дає новий список (D349). */
  locationId?: string | null;
  options: Pick<ClientFormOptions, "statuses" | "managers" | "applications">;
  /** Менеджер і власник створюють клієнтів, решта лише дивиться. */
  canCreate: boolean;
  canSeeDeleted: boolean;
  /** Є право на експорт у Excel (власник, менеджер, бухгалтер, D92). */
  canExport: boolean;
  loadMore: (query: {
    search?: string;
    statusId?: string;
    managerId?: string;
    applicationId?: string;
    includeDeleted?: boolean;
    offset: number;
  }) => Promise<LoadMoreResult>;
}

/** Екран «Клієнти»: пошук, фільтри, список частинами і «Новий клієнт» (для тих, хто може). */
export default function ClientsPageContent({
  page,
  filters,
  locationId = null,
  options,
  canCreate,
  canSeeDeleted,
  canExport,
  loadMore,
}: ClientsPageContentProps) {
  const isFiltered = hasActiveSearch(filters);
  return (
    <div className="flex flex-col gap-4">
      {canCreate ? (
        <>
          <Fab href="/clients/new" label="Новий клієнт" />
          <HeaderAction href="/clients/new">Новий клієнт</HeaderAction>
        </>
      ) : null}
      <ListToolbar
        controlsId={CLIENTS_CONTROLS_ID}
        search={
          <SearchField label="Пошук клієнтів" placeholder="Код, назва, телефон або контакт" />
        }
        filters={
          <ClientFilters
            statuses={options.statuses}
            managers={options.managers}
            applications={options.applications}
            activeCount={countActiveFilters(filters)}
            canSeeDeleted={canSeeDeleted}
          />
        }
      />
      {canExport ? (
        <ExportButton placement="header" list="clients" hint={INLINE_HINTS.exportClients} />
      ) : null}
      <ClientsList
        // Новий пошук чи фільтр: список починається спочатку, довантажені раніше клієнти зникають.
        key={JSON.stringify({ ...filters, locationId })}
        initialItems={page.items}
        initialHasMore={page.hasMore}
        filters={filters}
        loadMore={loadMore}
        empty={
          isFiltered ? (
            <EmptyState
              icon={<ClientsIcon />}
              title="Нічого не знайдено"
              description="Спробуйте іншу назву, код або номер телефону чи приберіть фільтри."
            />
          ) : (
            <EmptyState
              icon={<ClientsIcon />}
              title="Клієнтів ще немає"
              description={
                canCreate
                  ? "Додайте першого клієнта: код видасться сам."
                  : "Клієнти з'являться тут."
              }
              action={
                canCreate ? <ButtonLink href="/clients/new">Новий клієнт</ButtonLink> : undefined
              }
            />
          )
        }
      />
    </div>
  );
}
