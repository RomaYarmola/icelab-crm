import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ProfileContent from "@/components/profilePage/ProfileContent";
import AppShell from "@/components/shared/layout/AppShell";
import NewUserContent from "@/components/usersPage/NewUserContent";
import DraftsPreview from "@/components/uiKitPage/DraftsPreview";
import FinancePreview, {
  FinanceExpensesPreview,
  FinanceFixedPreview,
  FinanceMonthPreview,
  FinanceReportPreview,
} from "@/components/uiKitPage/FinancePreview";
import AnalyticsPreview from "@/components/uiKitPage/AnalyticsPreview";
import IntakePreview from "@/components/uiKitPage/IntakePreview";
import PaymentsPreview, {
  PAYMENTS_PREVIEW_SCREENS,
  type PaymentsPreviewScreen,
} from "@/components/uiKitPage/PaymentsPreview";
import ShipmentDayPreview from "@/components/uiKitPage/ShipmentDayPreview";
import ShipmentPreview from "@/components/uiKitPage/ShipmentPreview";
import NpPreview from "@/components/uiKitPage/NpPreview";
import BoxesPreview, {
  BOX_PREVIEW_SCREENS,
  type BoxPreviewScreen,
} from "@/components/uiKitPage/BoxesPreview";
import AuditPreview, {
  AUDIT_PREVIEW_SCREENS,
  type AuditPreviewScreen,
} from "@/components/uiKitPage/AuditPreview";
import ExportAllContent from "@/components/exportPage/ExportAllContent";
import DirectoriesPreview from "@/components/uiKitPage/DirectoriesPreview";
import CashPreview, {
  CASH_PREVIEW_SCREENS,
  type CashPreviewScreen,
} from "@/components/uiKitPage/CashPreview";
import ClientsPreview, {
  CLIENT_PREVIEW_SCREENS,
  type ClientPreviewScreen,
} from "@/components/uiKitPage/ClientsPreview";
import OrdersPreview, {
  ORDER_PREVIEW_SCREENS,
  type OrderPreviewScreen,
} from "@/components/uiKitPage/OrdersPreview";
import ProductionPreview, {
  PRODUCTION_PREVIEW_SCREENS,
  type ProductionPreviewScreen,
} from "@/components/uiKitPage/ProductionPreview";
import ShellPreviewContent from "@/components/uiKitPage/ShellPreviewContent";
import UserDetailContent from "@/components/usersPage/UserDetailContent";
import UsersPageContent from "@/components/usersPage/UsersPageContent";
import type { AppUser } from "@/server/guards";
import { buildLocationFilter, type LocationOption } from "@/server/locations";
import { can, isLocationBound, ROLE_LABELS, USER_ROLES, type UserRole } from "@/server/permissions";
import type { LoadMoreResult } from "@/app/(app)/clients/actions";
import type { LoadMoreOrdersResult } from "@/app/(app)/orders/actions";
import type { ClientListItem } from "@/server/client-views";
import type { SimilarClient } from "@/server/clients";
import type { DuplicateOrder, OrderTemplate } from "@/server/order-duplicates";
import type {
  ClientAddressOption,
  ClientContactOption,
  ClientRentOption,
  ClientOwnBoxOption,
  OrderPricing,
} from "@/server/order-form";
import type { UserListItem } from "@/server/users";
import type { FormState } from "@/utils/formState";

export const metadata: Metadata = { title: "Перегляд оболонки", robots: { index: false } };

const PREVIEW_LOCATIONS: LocationOption[] = [
  { id: "preview-kyiv", name: "Київ" },
  { id: "preview-lviv", name: "Львів" },
];

/** Заглушка збереження вибору локації: у каталозі справжньої cookie і входу немає. */
async function previewSetLocation(): Promise<{ ok: boolean }> {
  "use server";
  return { ok: true };
}

/** Заглушка відправки форм у каталозі: нічого не зберігає. */
async function previewFormAction(): Promise<FormState> {
  "use server";
  return { status: "success", message: "Приклад: у каталозі збереження вимкнено." };
}

/** Заглушка імпорту виписки в каталозі: нічого не читає й не пише. */
async function previewImportAction(): Promise<{ ok: false; error: string }> {
  "use server";
  return { ok: false, error: "Це лише перегляд: у каталозі імпорт вимкнено." };
}

/** Заглушка посилання з картки замовлення: вигадана адреса, сервіс не викликаємо. */
async function previewOrderLinkAction() {
  "use server";
  return { url: "https://example.com/iban-qr/preview" };
}

/** Заглушка посилань на оплату: сервіс не викликаємо. */
async function previewLinksAction() {
  "use server";
  return { links: {}, error: "Це лише перегляд: посилання не створюються." };
}

/** Заглушки екрана «Нова Пошта» у каталозі: у Нову Пошту нічого не відправляють. */
async function previewNpSenders() {
  "use server";
  return {
    ok: true as const,
    data: [
      { ref: "s1", name: "ФОП Коваль О. І." },
      { ref: "s2", name: "ТОВ «АйсЛаб»" },
    ],
  };
}

async function previewNpSync() {
  "use server";
  return {
    ok: true as const,
    result: {
      status: "done" as const,
      phase: "idle" as const,
      page: 1,
      message: "Довідники оновлено (перегляд).",
    },
  };
}

async function previewNpCities() {
  "use server";
  return [
    { ref: "kyiv", name: "Київ", area: "Київська" },
    { ref: "kyiv2", name: "Київське", area: "Одеська" },
  ];
}

async function previewNpWarehouses() {
  "use server";
  return [
    { ref: "w1", name: "Відділення №1: вул. Хрещатик, 1", number: "1" },
    { ref: "w5", name: "Відділення №5: вул. Лесі Українки, 5", number: "5" },
  ];
}

async function previewNpStreets() {
  "use server";
  return [
    { ref: "s1", name: "вул. Хрещатик" },
    { ref: "s2", name: "вул. Хорива" },
  ];
}

async function previewShipmentStep(orderId: string) {
  "use server";
  await new Promise((resolve) => setTimeout(resolve, 700));
  if (orderId === "o1") {
    return { ok: false as const, orderId, message: "RecipientAddress is invalid" };
  }
  return {
    ok: true as const,
    orderId,
    shipmentId: `s-${orderId}`,
    ttnNumber: `2045000000${orderId.slice(1)}`.padEnd(14, "0"),
    duplicate: false,
  };
}

async function previewNpSenderDetails() {
  "use server";
  return {
    ok: true as const,
    data: {
      contacts: [{ ref: "c1", name: "Коваль Олена" }],
      addresses: [{ ref: "a1", name: "Київ, відділення № 5" }],
    },
  };
}

/** Заглушка «екран виробництва відкрито»: у каталозі нічого не запускає й не позначає. */
async function previewOpenScreen(): Promise<{ status: "ok"; started: number; marked: number }> {
  "use server";
  return { status: "ok", started: 0, marked: 0 };
}

/** Заглушка «Показати ще» у журналі змін: нічого не довантажує. */
async function previewLoadMoreAudit(): Promise<{ ok: true; page: { items: []; hasMore: false } }> {
  "use server";
  return { ok: true, page: { items: [], hasMore: false } };
}

/** Заглушки читання в каталозі: список без довантаження, підказка коду й схожі клієнти для прикладу. */
async function previewLoadMore(): Promise<LoadMoreResult> {
  "use server";
  return { ok: true, page: { items: [], hasMore: false } };
}

async function previewLoadMoreOrders(): Promise<LoadMoreOrdersResult> {
  "use server";
  return { ok: true, page: { items: [], hasMore: false } };
}

async function previewSearchClients(): Promise<ClientListItem[]> {
  "use server";
  return [
    {
      id: "c1",
      code: "АА15",
      name: "Кафе «Вогник»",
      statusId: null,
      statusName: "Активний",
      managerId: null,
      managerName: null,
      primaryPhone: "+380501234567",
      isOneTime: false,
      isDeleted: false,
    },
    {
      id: "c2",
      code: "ВС57",
      name: "ФОП Іваненко",
      statusId: null,
      statusName: null,
      managerId: null,
      managerName: null,
      primaryPhone: null,
      isOneTime: false,
      isDeleted: false,
    },
  ];
}

async function previewOwnBoxes(): Promise<ClientOwnBoxOption[]> {
  "use server";
  return [{ id: "ob1", name: "Сірий великий", capacityKg: "20.000", kind: "ice" }];
}

async function previewContact(): Promise<ClientContactOption | null> {
  "use server";
  return { name: "Олена", phone: "+380671234567" };
}

async function previewRentPrice(): Promise<ClientRentOption | null> {
  "use server";
  return { rentPrice: null, noDeposit: false };
}

async function previewAddresses(): Promise<ClientAddressOption[]> {
  "use server";
  return [
    {
      id: "ad1",
      text: "Доставка: Кафе на Подолі, Київ, вул. Сагайдачного, 12",
      isDefault: true,
      kind: "np_address",
      recipientName: null,
      recipientPhone: null,
      recipientCompany: null,
      recipientEdrpou: null,
    },
    {
      id: "ad2",
      text: "Склад Нової Пошти: Львів, відділення № 14",
      isDefault: false,
      kind: "np_warehouse",
      recipientName: "Марія Петренко",
      recipientPhone: "+380501234567",
      recipientCompany: null,
      recipientEdrpou: null,
    },
  ];
}

async function previewPricing(): Promise<OrderPricing | null> {
  "use server";
  return {
    source: "default",
    pricePerKg: "75.00",
    markupPercent: 10,
    fractionalKg: false,
  };
}

async function previewDuplicates(): Promise<DuplicateOrder[]> {
  "use server";
  return [
    {
      id: "o1",
      number: 3472,
      status: "confirmed",
      orderDate: "2026-11-13",
      kgSold: "30.000",
      locationId: "preview-kyiv",
    },
  ];
}

async function previewRepeat(): Promise<OrderTemplate | null> {
  "use server";
  return {
    fromOrderId: "o1",
    fromNumber: 3472,
    locationId: "preview-kyiv",
    iceTypeId: "ice-16",
    kgSold: "30.000",
    extraIce: [],
    sourceId: "src-phone",
    deliveryMethod: "np",
    addressId: "ad2",
    deliveryText: null,
    timeWindow: "10:00-14:00",
    recipientName: "Марія Петренко",
    recipientPhone: "+380501234567",
    boxTypeId: "box-46",
    boxCount: 2,
    boxLines: [{ boxTypeId: "box-46", clientOwnBoxId: null, count: 2 }],
    boxOwnership: "ours",
    paymentKind: "fop",
    items: [
      {
        kind: "delivery",
        title: "Доставка по Києву",
        qty: "1.000",
        unit: "послуга",
        boxTypeId: null,
      },
    ],
  };
}

async function previewCode(): Promise<string | null> {
  "use server";
  return "АА16";
}

async function previewSimilar(): Promise<SimilarClient[]> {
  "use server";
  return [{ id: "c1", code: "АА15", name: "Кафе «Вогник»", reason: "name" }];
}

/** Вигадані користувачі для переглядів екранів «Користувачі». */
const PREVIEW_USERS: UserListItem[] = [
  {
    id: "00000000-0000-4000-8000-000000000001",
    email: "olena.koval@example.com",
    fullName: "Олена Коваль",
    role: "owner",
    locationId: null,
    locationName: null,
    phone: "+380501234567",
    isBookkeeper: false,
    isActive: true,
    createdAt: new Date("2026-11-01"),
    lastSignInAt: null,
  },
  {
    id: "00000000-0000-4000-8000-000000000002",
    email: "andrii.lead@example.com",
    fullName: "Андрій Старший",
    role: "location_lead",
    locationId: "preview-lviv",
    locationName: "Львів",
    phone: null,
    isBookkeeper: false,
    isActive: true,
    createdAt: new Date("2026-11-02"),
    lastSignInAt: null,
  },
  {
    id: "00000000-0000-4000-8000-000000000003",
    email: null,
    fullName: "Марія Менеджер",
    role: "manager",
    locationId: null,
    locationName: null,
    phone: null,
    isBookkeeper: false,
    isActive: false,
    createdAt: new Date("2026-11-03"),
    lastSignInAt: null,
  },
];

const PREVIEW_SCREENS = [
  "orders",
  "profile",
  "users",
  "new-user",
  "user",
  ...CLIENT_PREVIEW_SCREENS,
  ...ORDER_PREVIEW_SCREENS,
  ...PRODUCTION_PREVIEW_SCREENS,
  ...CASH_PREVIEW_SCREENS,
  ...AUDIT_PREVIEW_SCREENS,
  ...BOX_PREVIEW_SCREENS,
  "finance",
  "finance-expenses",
  "finance-fixed",
  "finance-month",
  "finance-report",
  "export",
  "directories",
  "np",
  "np-shipment",
  "np-day",
  "intake",
  "drafts",
  "analytics",
  "analytics-boxes",
  "analytics-delivery",
  "analytics-inactive",
  "analytics-reminders",
  ...PAYMENTS_PREVIEW_SCREENS,
] as const;

/**
 * Перегляд оболонки з вигаданим користувачем (`/ui-kit/shell/manager`).
 * Лише для розробки: у збірці сторінки немає. Посилання меню ведуть на справжні сторінки,
 * які вимагають входу. Параметр `?screen=` показує екрани з вигаданими даними: `orders`
 * (за замовчуванням), `profile`, `users`, `new-user`, `user`, а також екрани клієнтів і прайсу
 * (`clients`, `client` з `&tab=contacts|addresses|prices`, `prices`, `merge` тощо) і замовлень
 * (`order-list`, `order`, `new-order`, `edit-order` з `&status=draft|confirmed|in_production|packed|shipped|paid|closed|cancelled`)
 * і виробництва (`production`, `production-empty`, `production-wall`: режим «на стіні» лише для старшого локації)
 * і готівки (`cash`, `cash-empty`) і журналу змін (`audit`, `audit-empty`; на картках замовлення й клієнта
 * («Історія») лише для ролей з грошима) і «Експорт усього» (`export`; кнопки «Експорт у Excel» на списках
 * замовлень, клієнтів і готівки є лише ролям з правом на експорт).
 */
export default async function ShellPreviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ role: string }>;
  searchParams: Promise<{ screen?: string; tab?: string; status?: string }>;
}) {
  if (process.env.NODE_ENV === "production") notFound();

  const { role } = await params;
  const { screen: requestedScreen, tab, status } = await searchParams;
  const screen = PREVIEW_SCREENS.find((item) => item === requestedScreen) ?? "orders";
  const knownRole = USER_ROLES.find((item): item is UserRole => item === role);
  if (!knownRole || knownRole === "driver") notFound();

  const bound = isLocationBound(knownRole);
  const user: AppUser = {
    id: "preview",
    email: "preview@example.com",
    fullName: "Тестовий користувач",
    role: knownRole,
    locationId: bound ? "preview-location" : null,
    locationName: bound ? "Київ" : null,
  };

  return (
    <AppShell
      user={user}
      locationFilter={buildLocationFilter(user, PREVIEW_LOCATIONS, null)}
      setLocation={previewSetLocation}
    >
      {screen === "profile" ? (
        <ProfileContent
          fullName={user.fullName}
          email={user.email}
          roleLabel={ROLE_LABELS[user.role]}
          locationLabel={user.locationName ?? "Усі локації"}
        />
      ) : screen === "users" ? (
        <UsersPageContent
          users={PREVIEW_USERS}
          roles={previewRoles(PREVIEW_USERS)}
          total={PREVIEW_USERS.length}
        />
      ) : screen === "new-user" ? (
        <NewUserContent locations={PREVIEW_LOCATIONS} action={previewFormAction} />
      ) : screen === "user" ? (
        <UserDetailContent
          user={PREVIEW_USERS[1]!}
          locations={PREVIEW_LOCATIONS}
          isSelf={false}
          isJustCreated
          updateAction={previewFormAction}
        />
      ) : (CLIENT_PREVIEW_SCREENS as readonly string[]).includes(screen) ? (
        <ClientsPreview
          role={knownRole}
          screen={screen as ClientPreviewScreen}
          tab={tab}
          tabBase={`/ui-kit/shell/${knownRole}?screen=${screen}`}
          action={previewFormAction}
          loadMore={previewLoadMore}
          loadMoreOrders={previewLoadMoreOrders}
          previewCode={previewCode}
          findSimilar={previewSimilar}
          npPicker={{
            searchCities: previewNpCities,
            searchWarehouses: previewNpWarehouses,
            searchStreets: previewNpStreets,
            resolve: previewFormAction,
          }}
        />
      ) : (ORDER_PREVIEW_SCREENS as readonly string[]).includes(screen) ? (
        <OrdersPreview
          role={knownRole}
          screen={screen as OrderPreviewScreen}
          status={status}
          action={previewFormAction}
          loadMore={previewLoadMoreOrders}
          linkAction={previewOrderLinkAction}
          formActions={{
            searchClients: previewSearchClients,
            clientAddresses: previewAddresses,
            clientContact: previewContact,
            clientRentPrice: previewRentPrice,
            clientOwnBoxes: previewOwnBoxes,
            pricing: previewPricing,
            findDuplicates: previewDuplicates,
            repeatLast: previewRepeat,
          }}
        />
      ) : (PRODUCTION_PREVIEW_SCREENS as readonly string[]).includes(screen) ? (
        <ProductionPreview
          role={knownRole}
          screen={screen as ProductionPreviewScreen}
          actions={{
            transition: previewFormAction,
            updateOrder: previewFormAction,
            markAllSeen: previewFormAction,
            openScreen: previewOpenScreen,
          }}
        />
      ) : (CASH_PREVIEW_SCREENS as readonly string[]).includes(screen) ? (
        <CashPreview
          role={knownRole}
          screen={screen as CashPreviewScreen}
          actions={{ record: previewFormAction, reverse: previewFormAction }}
        />
      ) : (AUDIT_PREVIEW_SCREENS as readonly string[]).includes(screen) ? (
        <AuditPreview screen={screen as AuditPreviewScreen} loadMore={previewLoadMoreAudit} />
      ) : (BOX_PREVIEW_SCREENS as readonly string[]).includes(screen) ? (
        <BoxesPreview
          screen={screen as BoxPreviewScreen}
          isOwner={knownRole === "owner"}
          isProduction={knownRole === "production"}
          formAction={previewFormAction}
        />
      ) : screen === "drafts" ? (
        <DraftsPreview actions={{ confirm: previewFormAction, reject: previewFormAction }} />
      ) : (PAYMENTS_PREVIEW_SCREENS as readonly string[]).includes(screen) ? (
        <PaymentsPreview
          screen={screen as PaymentsPreviewScreen}
          formAction={previewFormAction}
          importAction={previewImportAction}
          linksAction={previewLinksAction}
        />
      ) : screen === "analytics" ||
        screen === "analytics-boxes" ||
        screen === "analytics-delivery" ||
        screen === "analytics-inactive" ||
        screen === "analytics-reminders" ? (
        <AnalyticsPreview
          tab={
            screen === "analytics-boxes"
              ? "boxes"
              : screen === "analytics-delivery"
                ? "delivery"
                : screen === "analytics-inactive"
                  ? "inactive"
                  : screen === "analytics-reminders"
                    ? "reminders"
                    : "panel"
          }
          ownOnly={knownRole === "manager"}
          formAction={previewFormAction}
        />
      ) : screen === "finance-report" ? (
        <FinanceReportPreview formAction={previewFormAction} />
      ) : screen === "finance-expenses" ? (
        <FinanceExpensesPreview formAction={previewFormAction} />
      ) : screen === "finance-fixed" ? (
        <FinanceFixedPreview formAction={previewFormAction} />
      ) : screen === "finance-month" ? (
        <FinanceMonthPreview formAction={previewFormAction} />
      ) : screen === "finance" ? (
        <FinancePreview formAction={previewFormAction} />
      ) : screen === "intake" ? (
        <IntakePreview formAction={previewFormAction} />
      ) : screen === "np-day" ? (
        <ShipmentDayPreview createStep={previewShipmentStep} saveRecipient={previewFormAction} />
      ) : screen === "np-shipment" ? (
        <ShipmentPreview formAction={previewFormAction} />
      ) : screen === "np" ? (
        <NpPreview
          formAction={previewFormAction}
          loadSenders={previewNpSenders}
          loadSenderDetails={previewNpSenderDetails}
          sync={previewNpSync}
          searchCities={previewNpCities}
          searchWarehouses={previewNpWarehouses}
        />
      ) : screen === "directories" ? (
        <DirectoriesPreview
          kind={tab}
          tabBase={`/ui-kit/shell/${knownRole}?screen=directories`}
          action={previewFormAction}
        />
      ) : screen === "export" ? (
        <ExportAllContent canSeeJournal={can(knownRole, "audit_log", "read")} />
      ) : (
        <ShellPreviewContent />
      )}
    </AppShell>
  );
}

/** Фільтр ролей прев'ю, як на сторінці «Користувачі». */
function previewRoles(users: typeof PREVIEW_USERS) {
  return USER_ROLES.map((value) => ({
    value,
    label: ROLE_LABELS[value],
    count: users.filter((user) => user.role === value).length,
  })).filter((option) => option.count > 0);
}
