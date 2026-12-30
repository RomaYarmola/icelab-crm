import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import {
  addAddressAction,
  addContactAction,
  assignRegionAction,
  changeClientPriceAction,
  changeClientRentPriceAction,
  deleteAddressAction,
  addOwnBoxAction,
  updateOwnBoxAction,
  deleteOwnBoxAction,
  deleteClientAction,
  deleteContactAction,
  resolveAddressAction,
  restoreClientAction,
  searchNpCitiesAction,
  searchNpStreetsAction,
  searchNpWarehousesAction,
  updateAddressAction,
  updateClientAction,
  updateContactAction,
} from "@/app/(app)/clients/actions";
import ClientCardContent from "@/components/clientsPage/ClientCardContent";
import { CLIENT_TABS, type ClientTab } from "@/constants/clients";
import { getDb } from "@/db/client";
import { requireUser } from "@/server/auth";
import { listEntityHistory } from "@/server/audit";
import { addLegacyDebtAction, resolveLegacyDebtAction } from "@/app/(app)/boxes/actions";
import { listBoxDebts, listClientBoxes, listLegacyDebts } from "@/server/box-debts";
import { listBoxTypeOptions } from "@/server/boxes";
import { getClientFormOptions } from "@/server/client-options";
import { listOwnBoxes } from "@/server/client-details";
import { getClient } from "@/server/clients";
import {
  CLIENT_ORDERS_PAGE_SIZE,
  listClientMonthlyKg,
  listClientOrders,
} from "@/server/client-orders";
import { loadMoreOrdersAction } from "@/app/(app)/orders/actions";
import { createSchedulesFromWeekAction } from "@/app/(app)/orders/schedule-actions";
import { planFromLastWeek } from "@/server/order-schedules";
import { can } from "@/server/permissions";
import { listActiveLocations } from "@/server/locations";
import { listDefaultPrices } from "@/server/prices";
import { currentBoxPrices } from "@/server/product-prices";
import { todayIso } from "@/utils/isoDate";

export const metadata: Metadata = { title: "Клієнт" };

const isTab = (value: string | undefined): value is ClientTab =>
  CLIENT_TABS.some((tab) => tab === value);

/** Картка клієнта. Вкладка в адресі (`?tab=`), доступ до розділу закриває layout, права на дані `getClient`. */
export default async function ClientPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string; created?: string; merged?: string }>;
}) {
  const { id } = await params;
  // Некоректний ідентифікатор не доходить до бази: тип uuid кинув би помилку замість «не знайдено».
  if (!z.uuid().safeParse(id).success) notFound();

  const user = await requireUser();
  const db = getDb();
  const [client, query] = await Promise.all([getClient(db, user, id), searchParams]);
  if (!client) notFound();
  // Приховані значення довідників, що вже стоять у клієнта, лишаються у виборі (D247).
  const options = await getClientFormOptions(db, user, [
    client.iceTypeId,
    client.applicationId,
    client.statusId,
    client.sourceId,
    client.defaultBoxTypeId,
    client.managerId,
  ]);

  // Прайс для порівняння потрібен лише тим, хто бачить ціни (вони ж мають право на прайс).
  const canSeePriceList = client.prices !== undefined && can(user.role, "default_prices", "read");
  const defaultPrices = canSeePriceList ? await listDefaultPrices(db, user) : null;
  // Прайс оренди боксів (D363): для порівняння зі своєю ціною оренди клієнта.
  const rentListPrices = canSeePriceList
    ? await currentBoxPrices(db, todayIso(), "box_rent")
    : null;
  // Прайс застави (D365): показати поруч із позначкою «Без застави».
  const depositListPrices = canSeePriceList
    ? await currentBoxPrices(db, todayIso(), "box_deposit")
    : null;

  // Історія змін (ТЗ §11): лише ролям, що бачать ціни клієнта, і лише коли відкрито її вкладку.
  const canSeeHistory = can(user.role, "client_prices", "read");
  const history =
    canSeeHistory && query.tab === "history"
      ? await listEntityHistory(db, user, { kind: "client", id })
      : null;

  // Вкладка «Бокси клієнта»: дані вантажимо лише з нею (D164).
  const ownBoxes = query.tab === "own_boxes" ? await listOwnBoxes(db, user, id) : [];

  // Вкладка «Бокси»: борги клієнта бачать усі, крім виробництва (D113); дані вантажимо лише з нею.
  const canSeeBoxes = can(user.role, "box_debts_stock", "read") && user.role !== "production";
  const boxes =
    canSeeBoxes && query.tab === "boxes"
      ? await loadBoxesTab(db, user, id)
      : canSeeBoxes
        ? EMPTY_BOXES
        : null;

  // Міста для цін клієнта (D308): потрібні лише тим, хто бачить ціни.
  const priceLocations = client.prices !== undefined ? await listActiveLocations(db) : [];

  // Вкладка «Замовлення» (D244): ті, хто бачить замовлення; дані вантажимо лише з нею.
  const canSeeOrders = can(user, "orders", "read");
  const orders =
    canSeeOrders && query.tab === "orders" ? await loadOrdersTab(db, user, id, todayIso()) : null;

  return (
    <ClientCardContent
      client={client}
      tab={isTab(query.tab) ? query.tab : "main"}
      options={options}
      defaultPrices={defaultPrices}
      rentListPrices={rentListPrices}
      depositListPrices={depositListPrices}
      priceLocations={priceLocations}
      canSeeHistory={canSeeHistory}
      history={history}
      ownBoxes={ownBoxes}
      boxes={boxes}
      orders={orders}
      canSeeOrders={canSeeOrders}
      canCreateOrders={user.role === "owner" || user.role === "manager"}
      today={todayIso()}
      notice={query.created ? "created" : query.merged ? "merged" : undefined}
      permissions={{
        canWrite: can(user.role, "clients", "write"),
        canEditPrices: can(user.role, "client_prices", "write"),
        isOwner: user.role === "owner",
      }}
      actions={{
        update: updateClientAction,
        assignRegion: assignRegionAction,
        remove: deleteClientAction,
        restore: restoreClientAction,
        addContact: addContactAction,
        updateContact: updateContactAction,
        deleteContact: deleteContactAction,
        addAddress: addAddressAction,
        updateAddress: updateAddressAction,
        deleteAddress: deleteAddressAction,
        addOwnBox: addOwnBoxAction,
        updateOwnBox: updateOwnBoxAction,
        deleteOwnBox: deleteOwnBoxAction,
        changePrice: changeClientPriceAction,
        changeRentPrice: changeClientRentPriceAction,
        np: {
          searchCities: searchNpCitiesAction,
          searchWarehouses: searchNpWarehousesAction,
          searchStreets: searchNpStreetsAction,
          resolve: resolveAddressAction,
        },
      }}
    />
  );
}

async function loadOrdersTab(
  db: ReturnType<typeof getDb>,
  user: Awaited<ReturnType<typeof requireUser>>,
  clientId: string,
  today: string,
) {
  const [page, months, plan] = await Promise.all([
    listClientOrders(db, user, clientId),
    listClientMonthlyKg(db, user, clientId, today),
    user.role === "owner" || user.role === "manager" ? planFromLastWeek(db, user, clientId) : null,
  ]);
  return {
    page,
    months,
    pageSize: CLIENT_ORDERS_PAGE_SIZE,
    loadMore: loadMoreOrdersAction,
    ...(plan ? { week: { plan, action: createSchedulesFromWeekAction } } : {}),
  };
}

const canManageLegacy = (role: string) => role === "owner" || role === "location_lead";

const EMPTY_BOXES = {
  debts: [],
  boxes: [],
  legacy: [],
  types: [],
  canManageLegacy: false,
  addLegacy: addLegacyDebtAction,
  resolveLegacy: resolveLegacyDebtAction,
};

async function loadBoxesTab(
  db: ReturnType<typeof getDb>,
  user: Awaited<ReturnType<typeof requireUser>>,
  clientId: string,
) {
  const [debts, boxes, legacy, types] = await Promise.all([
    listBoxDebts(db, user, { clientId }),
    listClientBoxes(db, user, clientId),
    listLegacyDebts(db, user, { clientId }),
    listBoxTypeOptions(db),
  ]);
  return {
    debts,
    boxes,
    legacy,
    types,
    canManageLegacy: canManageLegacy(user.role),
    addLegacy: addLegacyDebtAction,
    resolveLegacy: resolveLegacyDebtAction,
  };
}
