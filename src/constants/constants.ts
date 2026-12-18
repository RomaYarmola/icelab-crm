import type { deliveryMethod, orderStatus } from "@/db/schema/enums";

export const APP_NAME = "IceLab CRM";
export const APP_DESCRIPTION = "Облік клієнтів, замовлень, виробництва та оборотної тари IceLab";

/** Підпис у шапці, коли користувач бачить усі локації (власник, менеджер, бухгалтер). */
export const ALL_LOCATIONS_LABEL = "Усі локації";
/** Короткий підпис на кнопці локації в тісній шапці (D342), як у прототипі. */
export const ALL_LOCATIONS_SHORT_LABEL = "Усі";

/** Код статусу замовлення з бази (див. `order_status` у схемі). */
export type OrderStatus = (typeof orderStatus.enumValues)[number];

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  draft: "Чернетка",
  confirmed: "Підтверджено",
  in_production: "У виробництві",
  packed: "Запаковано",
  shipped: "Відправлено",
  paid: "Оплачено",
  closed: "Закрито",
  cancelled: "Скасовано",
};

/** Спосіб доставки з бази (див. `delivery_method` у схемі). */
export type OrderDeliveryMethod = (typeof deliveryMethod.enumValues)[number];

/**
 * Як називаємо статус «Відправлено» залежно від способу доставки (D367). У базі статус один
 * (`shipped`), змінюється лише підпис: власна доставка «Доставлено», самовивіз «Видано», Нова
 * Пошта й решта «Відправлено».
 */
const SHIPPED_LABELS: Partial<Record<OrderDeliveryMethod, string>> = {
  our_delivery: "Доставлено",
  pickup: "Видано",
};

/** Підпис статусу з урахуванням способу доставки (D367). Без способу як у `ORDER_STATUS_LABELS`. */
export function orderStatusLabel(status: OrderStatus, method?: OrderDeliveryMethod | null): string {
  if (status === "shipped" && method) return SHIPPED_LABELS[method] ?? ORDER_STATUS_LABELS.shipped;
  return ORDER_STATUS_LABELS[status];
}

/** Мінімальна довжина пароля (Supabase Auth і форми). Спільна для сервера й екранів. */
export const MIN_PASSWORD_LENGTH = 10;
