/** Розділи застосунку, які показуємо в меню. Кожному відповідає адреса, підпис і значок. */
export type NavItemId =
  | "orders"
  | "clients"
  | "production"
  | "boxes"
  | "payments"
  | "analytics"
  | "finance"
  | "cash"
  | "prices"
  | "audit"
  | "export"
  | "users"
  | "np"
  | "shipments"
  | "intake"
  | "directories"
  | "more";

export interface NavItem {
  id: NavItemId;
  /** Підпис у меню. */
  label: string;
  /** Заголовок сторінки в шапці, якщо він інший за підпис у меню (наприклад, «Ще» це «Профіль»). */
  title?: string;
  /** Коротший підпис у нижній панелі телефона, як у прототипі («Цех», D340). */
  barLabel?: string;
  href: string;
}

/**
 * Розділи, де дані ділить локація: лише на них у шапці вибір локації (D323, D349). Решта показує все
 * разом (прайс) або ділить за локаціями всередині (фінрезультат), тож вибір там зайвий.
 */
export const LOCATION_SCOPED_NAV_IDS = [
  "orders",
  // Клієнти з замовленнями в обраній локації й ціна для неї (D349), як у прототипі.
  "clients",
  "production",
  "payments",
  "cash",
  "shipments",
  "boxes",
  // Аналітика без вибору в шапці (D350): перемикач «Київ / Львів / Разом» на самій сторінці.
] as const satisfies readonly NavItemId[];

export const NAV_ITEMS: Record<NavItemId, NavItem> = {
  orders: { id: "orders", label: "Замовлення", href: "/orders" },
  clients: { id: "clients", label: "Клієнти", href: "/clients" },
  production: { id: "production", label: "Виробництво", barLabel: "Цех", href: "/production" },
  boxes: { id: "boxes", label: "Бокси", href: "/boxes" },
  payments: { id: "payments", label: "Оплати", href: "/payments" },
  // «Аналітика»: власник, менеджер, бухгалтер (B14); на телефоні в меню «Ще».
  analytics: { id: "analytics", label: "Аналітика", href: "/analytics" },
  // «Фінрезультат» (B15): лише власник; на телефоні в меню «Ще».
  finance: { id: "finance", label: "Фінрезультат", href: "/finance" },
  // Екрани всередині «Ще» («Готівка» для власника, менеджера, бухгалтера й старшого локації,
  // «Прайс» для власника, менеджера й бухгалтера, «Користувачі» для власника): у нижній панелі їх
  // немає, лише в меню «Ще».
  cash: { id: "cash", label: "Готівка", href: "/cash" },
  prices: { id: "prices", label: "Прайс", href: "/prices" },
  // Журнал змін: власник і бухгалтер (матриця `audit_log`), лише читання.
  audit: { id: "audit", label: "Журнал змін", href: "/audit" },
  // «Експорт усього»: уся база одним файлом Excel, лише власник (D94).
  export: { id: "export", label: "Експорт даних", href: "/export" },
  users: { id: "users", label: "Користувачі", href: "/users" },
  // У меню телефона пункт називається «Ще», а сама сторінка це профіль: у шапці так і пишемо.
  // «Нова Пошта»: ключ, відправник локацій, вага тари; власник і менеджер (B10, D386).
  // «ТТН на день» (B10): масове створення накладних Нової Пошти; власник, менеджер, старший локації.
  // Заголовок як у меню й у прототипі: «Накладні» (D328).
  shipments: { id: "shipments", label: "Накладні", href: "/shipments" },
  // «Прийом заявок»: бот Telegram, група й топіки, прив'язка користувачів; лише власник (B11).
  intake: { id: "intake", label: "Прийом заявок", href: "/intake" },
  np: { id: "np", label: "Нова Пошта", href: "/np" },
  // «Довідники» (B18, D247): типи льоду й тари, джерела, статуси й застосування; лише власник.
  directories: { id: "directories", label: "Довідники", href: "/directories" },
  more: { id: "more", label: "Ще", title: "Профіль", href: "/profile" },
};

/**
 * Групи бічної панелі комп'ютера, що згортаються (D313). Розділи поза групами стоять зверху без
 * назви. Порядок усередині групи береться з меню ролі (`navItemsFor`, `accountNavItemsFor`).
 */
export interface NavGroup {
  id: "reports" | "admin";
  label: string;
  items: readonly NavItemId[];
  /** Розгорнута, поки користувач сам її не згорнув. */
  isOpenByDefault: boolean;
}

export const NAV_GROUPS: readonly NavGroup[] = [
  {
    id: "reports",
    label: "Звіти",
    items: ["analytics", "finance", "prices"],
    isOpenByDefault: true,
  },
  {
    id: "admin",
    label: "Адміністрування",
    items: ["audit", "export", "users", "directories", "np", "intake"],
    isOpenByDefault: false,
  },
];
