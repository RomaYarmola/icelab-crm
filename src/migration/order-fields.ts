import { cellNumber, cellText } from "./cells";
import type { SourceLocation } from "./client-merge";

/**
 * Поля замовлення з таблиць (міграція B7, D82–D84). Чисті функції без бази: на вхід клітинка, на
 * вихід значення для CRM. Те, що не вдалося розпізнати, не вгадуємо: воно потрапляє в список проблем.
 */

// ---------- Статус (D82) ----------

export type LegacyOrderStatus =
  /** «Виконано»: закрите архівне замовлення. */
  | { kind: "closed"; assumed: false }
  /** Порожній статус вважаємо «Виконано» (Київ, 10 рядків), у протоколі позначаємо. */
  | { kind: "closed"; assumed: true }
  /** «Заплановано»: активне замовлення зі станом «Підтверджено» на дату виконання. */
  | { kind: "planned" }
  /** Невідомий статус не імпортуємо мовчки. */
  | { kind: "unknown"; text: string };

export function parseOrderStatus(value: unknown): LegacyOrderStatus {
  const text = cellText(value);
  switch (text.toLowerCase()) {
    case "":
      return { kind: "closed", assumed: true };
    case "виконано":
      return { kind: "closed", assumed: false };
    case "заплановано":
      return { kind: "planned" };
    default:
      return { kind: "unknown", text };
  }
}

// ---------- Тип льоду ----------

export type IceTypeCode = "2mm" | "3mm" | "16mm" | "19mm" | "block";

/**
 * «16мм», «16 мм», «16mm», «2mm», «3 mm» і подібні дають код типу льоду CRM (D242: «2 мм»
 * окремий тип). Порожнє чи невідоме дає `null`.
 */
export function parseIceType(value: unknown): IceTypeCode | null {
  const text = cellText(value).toLowerCase().replace(/\s+/g, "");
  if (text === "") return null;
  if (/^блок/.test(text)) return "block";
  const match = /^(2|3|16|19)(?:мм|mm|мм\.|mm\.)?$/.exec(text);
  if (!match) return null;
  return `${match[1]}mm` as IceTypeCode;
}

// ---------- Доставка ----------

export type DeliveryMethod = "pickup" | "our_delivery" | "np" | "bus" | "other";

/** Спосіб доставки за ключовими словами: самовивіз, НП, автобус чи маршрутка, наша доставка. */
export function parseDeliveryMethod(value: unknown): DeliveryMethod | null {
  const text = cellText(value).toLowerCase();
  if (text === "") return null;
  if (/самовивіз|самовивоз/.test(text)) return "pickup";
  if (/(?:^|[^а-яіїєґa-z])нп(?:[^а-яіїєґa-z]|$)|нова\s*пошта/.test(text)) return "np";
  if (/автобус|маршрутк/.test(text)) return "bus";
  if (/достав|кур'?єр/.test(text)) return "our_delivery";
  return "other";
}

// ---------- Тара й її статус (D84) ----------

export type LegacyBoxType =
  | { kind: "empty" }
  /** Наш бокс: код типу з довідника CRM. */
  | { kind: "ours"; boxTypeCode: "ours_long_46" | "ours_small_19" | "mini_9" }
  /** Бокс клієнта («клієнта»): окремий тип «Бокс клієнта». */
  | { kind: "client" }
  /** Продаж боксів (рядок без повернення). */
  | { kind: "sale" }
  /** «50кг», «30кг» тощо: відповідність Роман ще не дав (питання 8), у список «тара невідома». */
  | { kind: "unknown"; text: string };

/**
 * Тара за словником (Київ має близько 10 написань, Львів 44). Лише певні відповідності: довгий,
 * малий і міні наші бокси, бокс клієнта, продаж. Усе інше «невідома тара» з оригіналом у примітку.
 */
export function parseBoxType(value: unknown): LegacyBoxType {
  const text = cellText(value);
  if (text === "") return { kind: "empty" };
  const lower = text.toLowerCase();
  if (/продаж/.test(lower)) return { kind: "sale" };
  if (/клієнт/.test(lower)) return { kind: "client" };
  // «наш 15 кг (19л)», «наш 6 кг (9л)»: літри однозначно називають тип із довідника.
  if (/(?<!\d)19\s*л/.test(lower)) return { kind: "ours", boxTypeCode: "ours_small_19" };
  if (/(?<!\d)46\s*л/.test(lower)) return { kind: "ours", boxTypeCode: "ours_long_46" };
  if (/(?<!\d)9\s*л/.test(lower)) return { kind: "ours", boxTypeCode: "mini_9" };
  if (/міні|mini/.test(lower)) return { kind: "ours", boxTypeCode: "mini_9" };
  if (/довг/.test(lower)) return { kind: "ours", boxTypeCode: "ours_long_46" };
  if (/мал/.test(lower)) return { kind: "ours", boxTypeCode: "ours_small_19" };
  return { kind: "unknown", text };
}

export type LegacyBoxStatus = "returned" | "issued" | "at_client";

/** Статус тари: «Повернено», «Видано», «У клієнта». Порожнє й невідоме дають `null`. */
export function parseBoxStatus(value: unknown): LegacyBoxStatus | null {
  const lower = cellText(value).toLowerCase();
  if (lower.startsWith("поверн")) return "returned";
  if (lower.startsWith("видан")) return "issued";
  if (/^[ув]\s+клієнта/.test(lower)) return "at_client";
  return null;
}

// ---------- Оплата (D83) ----------

export type LegacyPayment =
  | { kind: "none" }
  /** Число в колонці «Оплата». */
  | { kind: "amount"; amount: number }
  /** Слово «оплачено» без суми. */
  | { kind: "paid" }
  /** Будь-який інший текст. */
  | { kind: "text"; text: string };

/**
 * Колонка «Оплата». Лише розбираємо клітинку, рішення, чи це готівка, лежить в іншому місці:
 * за замовчуванням (будь-яка оплата, у тому числі на ФОП) записів готівки не робимо, а суму й слово
 * пишемо в примітку замовлення (D83, питання 5).
 */
export function parseLegacyPayment(value: unknown): LegacyPayment {
  const text = cellText(value);
  if (text === "") return { kind: "none" };
  const amount = cellNumber(value);
  if (amount !== null) return amount > 0 ? { kind: "amount", amount } : { kind: "none" };
  if (/^оплачен/i.test(text)) return { kind: "paid" };
  return { kind: "text", text };
}

/**
 * У яких таблицях число в «Оплаті» це готівка. Роман відповів 09.12.2026 (D281): у київській
 * позначають готівку, оплати на ФОП ведуться окремо. Про львівську відповіді немає, тому там суму
 * лишаємо в примітці; коли Роман підтвердить, достатньо додати `"lviv"` сюди.
 */
export const CASH_PAYMENT_LOCATIONS: readonly SourceLocation[] = ["kyiv"];

export type PaymentPlan =
  | { kind: "none" }
  /** Запис готівки на цю суму (дата замовлення, примітка «міграція», автор власник). */
  | { kind: "cash"; amount: number }
  /** Слово «оплачено» без суми: дата оплати без запису готівки (D83). */
  | { kind: "paid_mark" }
  /** Сума чи текст не можна вважати готівкою: іде в примітку замовлення. */
  | { kind: "note"; text: string };

/** Що робимо з оплатою замовлення з таблиці цього міста (D83, D281). */
export function planPayment(location: SourceLocation, payment: LegacyPayment): PaymentPlan {
  switch (payment.kind) {
    case "none":
      return { kind: "none" };
    case "paid":
      return { kind: "paid_mark" };
    case "amount":
      return CASH_PAYMENT_LOCATIONS.includes(location)
        ? { kind: "cash", amount: payment.amount }
        : { kind: "note", text: `Оплата в таблиці: ${payment.amount}` };
    case "text":
      return { kind: "note", text: `Оплата в таблиці: ${payment.text}` };
  }
}

// ---------- Кілограми ----------

/** Кілограми замовлення: число з комою чи крапкою; нуль, від'ємне й текст дають `null`. */
export function parseKg(value: unknown): number | null {
  const kg = cellNumber(value);
  return kg !== null && kg > 0 ? kg : null;
}
