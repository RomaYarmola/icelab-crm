/** Підписи значень клієнтів (екрани «Клієнти»). Значення беремо з переліків у схемі бази. */

export const LEGAL_TYPE_LABELS = {
  person: "Фізособа",
  fop: "ФОП",
  company: "ТОВ",
} as const;

export type LegalTypeValue = keyof typeof LEGAL_TYPE_LABELS;

export const ADDRESS_KIND_LABELS = {
  delivery: "Адреса власної доставки",
  np_warehouse: "Відділення чи поштомат Нової Пошти",
  np_address: "Адреса для кур'єра Нової Пошти",
  bus: "Автобус",
} as const;

export type AddressKindValue = keyof typeof ADDRESS_KIND_LABELS;

/** Збережена адреса, на яку можна відправити Новою Поштою: відділення, поштомат чи кур'єр. */
export const isNpAddressKind = (kind: string) => kind === "np_warehouse" || kind === "np_address";

/** Перший пункт списку областей: клієнт без області отримує код з самих цифр (D42). */
export const NO_REGION_LABEL = "Без області (код з цифр)";

/**
 * Вкладки картки клієнта. «Ціни» і «Історія» бачать лише ролі з правом на ціни клієнта (власник,
 * менеджер, бухгалтер): в історії є й зміни цін.
 */
export const CLIENT_TABS = [
  "main",
  "orders",
  "contacts",
  "addresses",
  "own_boxes",
  "boxes",
  "prices",
  "history",
] as const;
export type ClientTab = (typeof CLIENT_TABS)[number];

export const CLIENT_TAB_LABELS: Record<ClientTab, string> = {
  main: "Основне",
  orders: "Замовлення",
  contacts: "Контакти",
  addresses: "Адреси",
  own_boxes: "Бокси клієнта",
  boxes: "Бокси",
  prices: "Ціни",
  history: "Історія",
};
