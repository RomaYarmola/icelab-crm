import { ORDER_STATUS_LABELS, type OrderDeliveryMethod, type OrderStatus } from "./constants";

/** Підписи значень замовлень (екрани «Замовлення»). Значення беремо з переліків у схемі бази. */

export const DELIVERY_METHOD_LABELS = {
  pickup: "Самовивіз",
  our_delivery: "Власна доставка",
  np: "Нова Пошта",
  bus: "Автобус",
  other: "Інше",
} as const;

/**
 * Способи доставки, які можна обрати в формі замовлення (Роман, 20.11.2026): самовивіз, Нова Пошта
 * і власна адресна доставка. «Автобус» та «Інше» лишаються в базі для старих замовлень.
 */
/** Нова Пошта: два варіанти відправки (Роман, 20.11.2026). */
export const NP_DELIVERY_KIND_LABELS = {
  warehouse: "На відділення або поштомат",
  courier: "Адресна, кур'єром",
} as const;

export type NpDeliveryKindValue = keyof typeof NP_DELIVERY_KIND_LABELS;

export const SELECTABLE_DELIVERY_METHODS = ["pickup", "np", "our_delivery"] as const;

/**
 * Чи можна брати з клієнта платну доставку (D235): Новою Поштою клієнт платить перевізнику сам, а
 * при самовивозі доставки немає.
 */
export const canChargeDelivery = (method: string) => method !== "np" && method !== "pickup";

export type DeliveryMethodValue = keyof typeof DELIVERY_METHOD_LABELS;

export const BOX_OWNERSHIP_LABELS = {
  ours: "Наша тара",
  client: "Тара клієнта",
  sold: "Продана клієнту",
} as const;

/** Спосіб оплати з типу клієнта (D258): ФОП → «ФОП», ТОВ → «ТОВ», фізособа й без типу: вибір вручну. */
export function paymentKindForLegalType(
  legalType: string | null | undefined,
): "" | "fop" | "company" {
  return legalType === "fop" ? "fop" : legalType === "company" ? "company" : "";
}

/**
 * Спосіб оплати для клієнта (D302): спершу «Звичайний спосіб оплати» з картки, інакше з типу клієнта
 * (D258). Порожній рядок: вибирає менеджер.
 */
export function paymentKindForClient(client: {
  usualPaymentKind?: string | null;
  legalType?: string | null;
}): "" | "cash" | "fop" | "company" {
  const usual = client.usualPaymentKind;
  if (usual === "cash" || usual === "fop" || usual === "company") return usual;
  return paymentKindForLegalType(client.legalType);
}

/** Способи оплати, з яких вибирають у формі (без «Не вказано», D258). */
export const SELECTABLE_PAYMENT_KINDS = ["cash", "fop", "company"] as const;

export const PAYMENT_KIND_LABELS = {
  cash: "Готівка",
  fop: "ФОП",
  company: "ТОВ",
  unknown: "Не вказано",
} as const;

/** Той самий спосіб усередині рядка («оплата: …»): «ФОП» і «ТОВ» лишаються великими. */
export const PAYMENT_KIND_INLINE_LABELS = {
  cash: "готівка",
  fop: "ФОП",
  company: "ТОВ",
  unknown: "не вказано",
} as const;

/** Статуси для вибору у фільтрі (D51). «У виробництві» більше не ставлять (D384), тут його немає. */
export const ORDER_STATUS_ORDER: OrderStatus[] = [
  "draft",
  "confirmed",
  "packed",
  "shipped",
  "paid",
  "closed",
  "cancelled",
];

export { ORDER_STATUS_LABELS };

/** Напис на кнопці кроку вперед: до якого статусу переводить. */
export const FORWARD_BUTTON_LABELS: Partial<Record<OrderStatus, string>> = {
  confirmed: "Підтвердити замовлення",
  packed: "Позначити запакованим",
  shipped: "Позначити відправленим",
  paid: "Позначити оплаченим",
};

/** Що сказати після групової зміни (D299): «Позначено запакованими: 3». */
export const BULK_DONE_LABELS: Partial<Record<OrderStatus, string>> = {
  confirmed: "Підтверджено",
  packed: "Позначено запакованими",
  shipped: "Позначено відправленими",
};

/**
 * Кнопки й підсумки кроку «Відправлено» для власної доставки й самовивозу (D367): одна кнопка
 * «Позначити доставленим» чи «Позначити виданим», групою «…доставленими» чи «…виданими».
 */
const SHIPPED_WORDING: Partial<
  Record<OrderDeliveryMethod, { button: string; bulkButton: string; bulkDone: string }>
> = {
  our_delivery: {
    button: "Позначити доставленим",
    bulkButton: "Позначити доставленими",
    bulkDone: "Позначено доставленими",
  },
  pickup: {
    button: "Позначити виданим",
    bulkButton: "Позначити виданими",
    bulkDone: "Позначено виданими",
  },
};

/** Напис на кнопці кроку вперед з урахуванням способу доставки (D367). */
export function forwardButtonLabel(
  to: OrderStatus,
  method?: OrderDeliveryMethod | null,
): string | undefined {
  if (to === "shipped" && method && SHIPPED_WORDING[method]) return SHIPPED_WORDING[method].button;
  return FORWARD_BUTTON_LABELS[to];
}

/** Один спосіб доставки на всі обрані замовлення, або `null`, коли вони різні. */
function sameMethod(methods: readonly OrderDeliveryMethod[]): OrderDeliveryMethod | null {
  const [first] = methods;
  return first && methods.every((method) => method === first) ? first : null;
}

/** Напис групової кнопки (D299, D367): «Позначити доставленими», коли всі обрані з власною доставкою. */
export function bulkForwardLabel(
  to: OrderStatus,
  methods: readonly OrderDeliveryMethod[],
): string | undefined {
  const method = to === "shipped" ? sameMethod(methods) : null;
  return (method && SHIPPED_WORDING[method]?.bulkButton) || FORWARD_BUTTON_LABELS[to];
}

/** Підсумок групової зміни (D299, D367): «Позначено доставленими: 3». */
export function bulkDoneLabel(
  to: OrderStatus,
  methods: readonly OrderDeliveryMethod[],
): string | undefined {
  const method = to === "shipped" ? sameMethod(methods) : null;
  return (method && SHIPPED_WORDING[method]?.bulkDone) || BULK_DONE_LABELS[to];
}

/**
 * Підписи у фільтрі статусу (D367): «Відправлено» в базі один статус для всіх способів доставки,
 * тож у фільтрі він названий усіма трьома словами.
 */
export const STATUS_FILTER_LABELS: Record<OrderStatus, string> = {
  ...ORDER_STATUS_LABELS,
  shipped: "Відправлено, доставлено, видано",
};

export const BACK_BUTTON_LABEL = "Повернути на крок назад";
export const CANCEL_BUTTON_LABEL = "Скасувати замовлення";
/** Скасоване знову стає чернеткою (D410). */
export const RESTORE_BUTTON_LABEL = "Повернути замовлення";

/** Підпис поля примітки для переходу, що її потребує. */
export const NOTE_LABELS = {
  cancel: "Причина скасування",
  back: "Чому повертаєте на крок назад",
  forward: "Примітка до оплати",
} as const;
