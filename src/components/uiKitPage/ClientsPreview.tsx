import { CLIENT_TABS, type ClientTab } from "@/constants/clients";
import type { LoadMoreResult } from "@/app/(app)/clients/actions";
import type { LoadMoreOrdersResult } from "@/app/(app)/orders/actions";
import type { OrderListItem } from "@/server/order-views";
import type { ClientFormOptions } from "@/server/client-options";
import type { AuditPage } from "@/server/audit";
import type { MergePreview } from "@/server/client-merge";
import type { ClientCardView, ClientListItem } from "@/server/client-views";
import type { SimilarClient } from "@/server/clients";
import { can, type UserRole } from "@/server/permissions";
import type { ClientPriceHistoryItem, DefaultPriceHistoryItem } from "@/server/prices";
import type { FormState } from "@/utils/formState";
import { PREVIEW_AUDIT_ENTRIES } from "./AuditPreview";
import ClientCardContent from "../clientsPage/ClientCardContent";
import type { NpPickerActions } from "../clientsPage/clientActions";
import ClientsPageContent from "../clientsPage/ClientsPageContent";
import MergeClientsContent from "../clientsPage/MergeClientsContent";
import NewClientContent from "../clientsPage/NewClientContent";
import PricesPageContent from "../pricesPage/PricesPageContent";

/**
 * Екрани клієнтів і прайсу з вигаданими даними для перегляду `/ui-kit/shell/<роль>?screen=…`.
 * Нічого не зберігають: дії-заглушки лише відповідають успіхом. Показують те, що бачить роль
 * (наприклад, старший локації не бачить вкладки «Ціни»).
 */

export const CLIENT_PREVIEW_SCREENS = [
  "clients",
  "clients-empty",
  "clients-found-nothing",
  "new-client",
  "client",
  "client-deleted",
  "prices",
  "merge",
  "merge-summary",
] as const;
export type ClientPreviewScreen = (typeof CLIENT_PREVIEW_SCREENS)[number];

const TODAY = "2026-11-12";

const OPTIONS: ClientFormOptions = {
  regions: [
    { prefix: "АА", name: "Київ" },
    { prefix: "АІ", name: "Київська область" },
    { prefix: "ВС", name: "Львівська область" },
    { prefix: "ВО", name: "Тернопільська область" },
  ],
  iceTypes: [
    { id: "ice-3", name: "3 мм" },
    { id: "ice-16", name: "16 мм" },
    { id: "ice-19", name: "19 мм" },
  ],
  applications: [
    { id: "app-bar", name: "Бар" },
    { id: "app-logistics", name: "Логістика" },
    { id: "app-kids", name: "Дитячі свята" },
  ],
  statuses: [
    { id: "st-active", name: "Активний" },
    { id: "st-warm", name: "Підігрітий" },
    { id: "st-paused", name: "Пауза" },
    { id: "st-irrelevant", name: "Неактуально" },
  ],
  sources: [
    { id: "src-site", name: "Сайт" },
    { id: "src-phone", name: "Телефон" },
  ],
  boxTypes: [
    { id: "box-46", name: "Довгий 46 л", capacityKg: "33.000", isClientOwned: false, kind: "ice" },
  ],
  managers: [
    { id: "mgr-1", name: "Олена Коваль" },
    { id: "mgr-2", name: "Марія Менеджер" },
  ],
  activeStatusId: "st-active",
};

const LIST: ClientListItem[] = [
  {
    id: "c1",
    code: "АА15",
    name: "Кафе «Вогник»",
    statusId: "st-active",
    statusName: "Активний",
    managerId: "mgr-1",
    managerName: "Олена Коваль",
    primaryPhone: "+380501234567",
    isOneTime: false,
    isDeleted: false,
  },
  {
    id: "c2",
    code: "ВС57",
    name: "ФОП Іваненко Петро Олексійович",
    statusId: "st-warm",
    statusName: "Підігрітий",
    managerId: "mgr-2",
    managerName: "Марія Менеджер",
    primaryPhone: "+380679998877",
    isOneTime: false,
    isDeleted: false,
  },
  {
    id: "c3",
    code: "21",
    name: "Склад №4",
    statusId: "st-paused",
    statusName: "Пауза",
    managerId: null,
    managerName: null,
    primaryPhone: null,
    isOneTime: false,
    isDeleted: false,
  },
  {
    id: "c4",
    code: "АІ8",
    name: "Івент-агенція «Дим»",
    statusId: "st-active",
    statusName: "Активний",
    managerId: "mgr-1",
    managerName: "Олена Коваль",
    primaryPhone: "+380931112233",
    isOneTime: false,
    isDeleted: true,
  },
];

const CLIENT_PRICES: ClientPriceHistoryItem[] = [
  {
    id: "p1",
    iceTypeId: "ice-16",
    iceTypeName: "16 мм",
    locationId: "loc-kyiv",
    locationName: "Київ",
    pricePerKg: "70.00",
    validFrom: "2026-10-01",
    validTo: null,
  },
  {
    id: "p2",
    iceTypeId: "ice-16",
    iceTypeName: "16 мм",
    locationId: "loc-kyiv",
    locationName: "Київ",
    pricePerKg: "65.00",
    validFrom: "2026-06-01",
    validTo: "2026-09-30",
  },
  {
    id: "p3",
    iceTypeId: null,
    iceTypeName: null,
    locationId: "loc-lviv",
    locationName: "Львів",
    pricePerKg: "68.00",
    validFrom: "2026-11-20",
    validTo: null,
  },
];

const DEFAULT_PRICES: DefaultPriceHistoryItem[] = [
  {
    id: "d1",
    iceTypeId: "ice-3",
    iceTypeName: "3 мм",
    pricePerKg: "80.00",
    validFrom: "2026-01-01",
    validTo: null,
  },
  {
    id: "d2",
    iceTypeId: "ice-16",
    iceTypeName: "16 мм",
    pricePerKg: "75.00",
    validFrom: "2026-01-01",
    validTo: null,
  },
  {
    id: "d3",
    iceTypeId: "ice-19",
    iceTypeName: "19 мм",
    pricePerKg: "72.00",
    validFrom: "2026-03-01",
    validTo: null,
  },
  {
    id: "d4",
    iceTypeId: "ice-19",
    iceTypeName: "19 мм",
    pricePerKg: "70.00",
    validFrom: "2025-09-01",
    validTo: "2026-02-28",
  },
];

function cardFor(role: UserRole, overrides: Partial<ClientCardView> = {}): ClientCardView {
  const client: ClientCardView = {
    id: "c1",
    code: "АА15",
    name: "Кафе «Вогник»",
    legalType: "fop",
    usualPaymentKind: null,
    edrpou: "1234567890",
    iceTypeId: "ice-16",
    applicationId: "app-bar",
    statusId: "st-active",
    managerId: "mgr-1",
    sourceId: "src-site",
    defaultBoxTypeId: "box-46",
    markupPercentOverride: "5.00",
    notes: "Просить привозити до 10:00.",
    inactiveDaysThreshold: 30,
    isOneTime: false,
    fractionalKg: false,
    isPlaceholder: false,
    mergedIntoId: null,
    createdAt: new Date("2026-10-01"),
    updatedAt: new Date("2026-11-10"),
    statusName: "Активний",
    applicationName: "Бар",
    iceTypeName: "16 мм",
    managerName: "Олена Коваль",
    sourceName: "Сайт",
    boxTypeName: "Довгий 46 л",
    isDeleted: false,
    contacts: [
      {
        id: "ct1",
        name: "Марія Петренко",
        phone: "+380501234567",
        role: "Закупівлі",
        isPrimary: true,
      },
      { id: "ct2", name: "Іван", phone: "+380671112233", role: null, isPrimary: false },
    ],
    addresses: [
      {
        id: "ad1",
        kind: "delivery",
        label: "Бар на Подолі",
        cityText: "Київ",
        addressText: "вул. Сагайдачного, 12",
        recipientName: "Марія",
        recipientPhone: null,
        recipientCompany: null,
        recipientEdrpou: null,
        npCityRef: null,
        npWarehouseRef: null,
        npWarehouseNumber: null,
        npStreetRef: null,
        npStreetName: null,
        building: null,
        flat: null,
        timeWindow: "10:00-14:00",
        isDefault: true,
        isResolved: false,
      },
      {
        id: "ad2",
        kind: "np_warehouse",
        label: null,
        cityText: "Львів",
        addressText: null,
        recipientName: null,
        recipientPhone: null,
        recipientCompany: null,
        recipientEdrpou: null,
        npCityRef: null,
        npWarehouseRef: null,
        npWarehouseNumber: "14",
        npStreetRef: null,
        npStreetName: null,
        building: null,
        flat: null,
        timeWindow: null,
        isDefault: false,
        isResolved: false,
      },
      {
        id: "ad3",
        kind: "np_address",
        label: "Офіс",
        cityText: "Київ",
        addressText: "вул. Хрещатик, буд. 22, кв. 5",
        recipientName: "Коваль Олена",
        recipientPhone: "+380501234567",
        recipientCompany: null,
        recipientEdrpou: null,
        npCityRef: "city-kyiv",
        npWarehouseRef: null,
        npWarehouseNumber: null,
        npStreetRef: "street-1",
        npStreetName: "вул. Хрещатик",
        building: "22",
        flat: "5",
        timeWindow: null,
        isDefault: false,
        isResolved: true,
      },
    ],
    ...overrides,
  };
  // Ціни є лише в ролей з правом на них: так само, як це робить `toClientCardView`.
  if (can(role, "client_prices", "read")) client.prices = CLIENT_PRICES;
  return client;
}

const MERGE_PREVIEW: MergePreview = {
  main: { id: "c1", code: "АА15", name: "Кафе «Вогник»" },
  duplicate: { id: "c9", code: "АА16", name: "Кафе Вогник (дубль)" },
  moves: {
    contacts: 1,
    addresses: 2,
    priceTypes: 1,
    priceTypesKept: 1,
    references: { orders: 3 },
  },
};

interface ClientsPreviewProps {
  role: UserRole;
  screen: ClientPreviewScreen;
  tab: string | undefined;
  /** Адреса каталогу, на яку ведуть вкладки картки: `?screen=client&tab=…`. */
  tabBase: string;
  action: (previous: FormState, formData: FormData) => Promise<FormState>;
  loadMore: () => Promise<LoadMoreResult>;
  loadMoreOrders: () => Promise<LoadMoreOrdersResult>;
  previewCode: () => Promise<string | null>;
  findSimilar: () => Promise<SimilarClient[]>;
  npPicker: NpPickerActions;
}

export default function ClientsPreview({
  role,
  screen,
  tab,
  tabBase,
  action,
  loadMore,
  loadMoreOrders,
  previewCode,
  findSimilar,
  npPicker,
}: ClientsPreviewProps) {
  const canWrite = can(role, "clients", "write");
  const filters = {
    search: "",
    statusId: "",
    managerId: "",
    applicationId: "",
    includeDeleted: false,
  };

  if (screen === "clients" || screen === "clients-empty" || screen === "clients-found-nothing") {
    const items = screen === "clients" ? (role === "owner" ? LIST : LIST.slice(0, 3)) : [];
    return (
      <ClientsPageContent
        page={{ items, hasMore: screen === "clients" }}
        filters={screen === "clients-found-nothing" ? { ...filters, search: "Вогнык" } : filters}
        options={OPTIONS}
        canCreate={canWrite}
        canSeeDeleted={role === "owner"}
        canExport={can(role, "excel_export", "write")}
        loadMore={loadMore}
      />
    );
  }

  if (screen === "new-client") {
    return (
      <NewClientContent
        options={OPTIONS}
        defaultManagerId="mgr-1"
        actions={{ create: action, previewCode, findSimilar }}
      />
    );
  }

  if (screen === "prices") {
    return (
      <PricesPageContent
        prices={DEFAULT_PRICES}
        iceTypes={OPTIONS.iceTypes}
        today={TODAY}
        canEdit={can(role, "default_prices", "write")}
        action={action}
        boxTypes={[
          { id: "box-9", name: "Міні 9 л" },
          { id: "box-19", name: "Малий 19 л" },
          { id: "box-46", name: "Довгий 46 л" },
        ]}
        boxPrices={[
          {
            id: "bp1",
            boxTypeId: "box-9",
            boxTypeName: "Міні 9 л",
            pricePerUnit: "500.00",
            validFrom: "2026-11-01",
            validTo: null,
          },
          {
            id: "bp2",
            boxTypeId: "box-46",
            boxTypeName: "Довгий 46 л",
            pricePerUnit: "650.00",
            validFrom: "2026-11-01",
            validTo: null,
          },
        ]}
        boxAction={action}
        products={[
          {
            id: "pr-ice",
            code: "ice",
            name: "Лід",
            kind: "ice",
            unit: "кг",
            producedByWorkshop: true,
            allowedDeliveryMethods: null,
            isActive: true,
          },
          {
            id: "pr-nitrogen",
            code: "nitrogen",
            name: "Рідкий азот",
            kind: "other",
            unit: "кг",
            producedByWorkshop: true,
            allowedDeliveryMethods: ["pickup", "our_delivery"],
            isActive: true,
          },
        ]}
        productPrices={{
          nitrogen: [{ id: "np1", pricePerUnit: "90.00", validFrom: "2026-11-23", validTo: null }],
        }}
        productAction={action}
        createProductAction={action}
        updateProductAction={action}
      />
    );
  }

  if (screen === "merge" || screen === "merge-summary") {
    return (
      <MergeClientsContent
        main={MERGE_PREVIEW.main}
        candidates={screen === "merge" ? [{ ...LIST[1]!, id: "c9" }] : []}
        query={screen === "merge" ? "іван" : ""}
        preview={screen === "merge-summary" ? MERGE_PREVIEW : null}
        previewError={null}
        action={action}
      />
    );
  }

  const activeTab: ClientTab = CLIENT_TABS.find((id) => id === tab) ?? "main";
  const noop = action;
  // Історія змін клієнта (ТЗ §11): лише ролі з правом на ціни клієнта.
  const canSeeHistory = can(role, "client_prices", "read");
  const history: AuditPage | null =
    canSeeHistory && activeTab === "history"
      ? {
          items: PREVIEW_AUDIT_ENTRIES.filter((item) => item.sectionLabel === "Замовлення")
            .slice(0, 3)
            .map((item) => ({ ...item, tableLabel: "Клієнт", href: null })),
          hasMore: false,
        }
      : null;
  return (
    <ClientCardContent
      client={cardFor(role, screen === "client-deleted" ? { isDeleted: true } : {})}
      tab={activeTab}
      options={OPTIONS}
      defaultPrices={can(role, "default_prices", "read") ? DEFAULT_PRICES : null}
      priceLocations={[
        { id: "loc-kyiv", name: "Київ" },
        { id: "loc-lviv", name: "Львів" },
      ]}
      canSeeHistory={canSeeHistory}
      history={history}
      canSeeOrders={can(role, "orders", "read")}
      canCreateOrders={role === "owner" || role === "manager"}
      orders={
        can(role, "orders", "read") && activeTab === "orders"
          ? {
              page: { items: previewClientOrders(role), hasMore: true },
              months: PREVIEW_MONTHS,
              pageSize: 20,
              loadMore: loadMoreOrders,
            }
          : null
      }
      today={TODAY}
      tabHref={(id) => (id === "main" ? tabBase : `${tabBase}&tab=${id}`)}
      permissions={{
        canWrite,
        canEditPrices: can(role, "client_prices", "write"),
        isOwner: role === "owner",
      }}
      actions={{
        update: noop,
        assignRegion: noop,
        remove: noop,
        restore: noop,
        addContact: noop,
        updateContact: noop,
        deleteContact: noop,
        addAddress: noop,
        updateAddress: noop,
        deleteAddress: noop,
        addOwnBox: noop,
        updateOwnBox: noop,
        deleteOwnBox: noop,
        changePrice: noop,
        changeRentPrice: noop,
        np: npPicker,
      }}
    />
  );
}

/** Вигадані кг по місяцях для вкладки «Замовлення»: старші першими, два місяці без замовлень. */
const PREVIEW_MONTHS = [
  ["2025-12", 0],
  ["2026-01", 0],
  ["2026-02", 120],
  ["2026-03", 180],
  ["2026-04", 260],
  ["2026-05", 410],
  ["2026-06", 640],
  ["2026-07", 720],
  ["2026-08", 690],
  ["2026-09", 380],
  ["2026-10", 240],
  ["2026-11", 150],
].map(([month, kg]) => ({ month: month as string, kg: kg as number }));

/** Останні замовлення клієнта для перегляду; суми лише ролям, що бачать гроші. */
function previewClientOrders(role: UserRole): OrderListItem[] {
  const statuses = ["draft", "confirmed", "shipped", "paid", "closed", "closed"] as const;
  return statuses.map((status, index) => ({
    id: `co${index + 1}`,
    number: 3480 - index * 7,
    clientId: "c1",
    clientCode: "АА15",
    clientName: "Кафе «Вогник»",
    locationId: "preview-kyiv",
    locationName: "Київ",
    status,
    orderDate: `2026-11-${String(14 - index * 2).padStart(2, "0")}`,
    iceTypeName: "16 мм",
    kgSold: index === 2 ? "45.000" : "30.000",
    kgToProduce: index === 2 ? "45.000" : "30.000",
    deliveryMethod: index % 2 === 0 ? "our_delivery" : "pickup",
    ...(can(role, "order_money", "read") ? { total: index === 2 ? "3375.00" : "2250.00" } : {}),
  }));
}
