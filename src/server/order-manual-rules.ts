import { isNpAddressKind } from "@/constants/clients";
import { addDays, todayIso } from "@/utils/isoDate";
import { ValidationError } from "./errors";
import type { UserRole } from "./permissions";

/**
 * Правила форми замовлення за ТЗ 6.3 (№4, №5, №6, №10, D258, D260). Діють на замовлення, які людина
 * створює чи змінює у формі. Чернетки з бота й сайту створюються й без цих даних (дата з заявки,
 * без кг, способу оплати чи джерела), але без способу оплати не підтверджуються (`order-status.ts`).
 */

/** Найраніша дата замовлення: учорашня для власника й старшого локації, сьогоднішня для решти (ТЗ 6.3). */
export function minOrderDate(role: UserRole, now: Date = new Date()): string {
  const today = todayIso(now);
  return role === "owner" || role === "location_lead" ? addDays(today, -1) : today;
}

/** Дата не раніша за дозволену (за київською датою). */
export function assertOrderDateAllowed(role: UserRole, date: string, now: Date = new Date()) {
  const min = minOrderDate(role, now);
  if (date < min) {
    throw new ValidationError(
      role === "owner" || role === "location_lead"
        ? "Дата замовлення не може бути ранішою за вчорашню."
        : "Дата замовлення не може бути ранішою за сьогоднішню.",
    );
  }
}

/** Телефон отримувача для Нової Пошти: український мобільний у форматі +380XXXXXXXXX. */
export const isUaPhone = (phone: string | null | undefined) => /^\+380\d{9}$/.test(phone ?? "");

/** Вибрана адреса й позначка «потребує уточнення» замовлення Новою Поштою. */
type NpAddressFacts = {
  addressId: string | null | undefined;
  /** Вид вибраної збереженої адреси; `null`, коли адреси не вибрано. */
  addressKind: string | null;
};

/** Нова Пошта: збережена адреса клієнта її виду або позначка «адреса потребує уточнення» (D260). */
function assertNpAddress({ addressId, addressKind }: NpAddressFacts, npAddressPending: boolean) {
  if (!addressId && !npAddressPending) {
    throw new ValidationError(
      "Для Нової Пошти оберіть адресу клієнта або позначте «Адреса потребує уточнення».",
    );
  }
  if (addressKind !== null && !isNpAddressKind(addressKind)) {
    throw new ValidationError(
      "Ця адреса не для Нової Пошти: оберіть відділення, поштомат чи адресу для кур'єра.",
    );
  }
}

/** Нова Пошта: телефон отримувача у форматі +380XXXXXXXXX (D260). */
function assertNpPhone(phone: string | null | undefined) {
  if (!isUaPhone(phone)) {
    throw new ValidationError(
      "Для Нової Пошти потрібен телефон отримувача у форматі +380XXXXXXXXX.",
    );
  }
}

export type ManualOrderFacts = {
  kgSold: number;
  /** Є продаж боксів чи товар без льоду (D174, D176): тоді замовлення можливе без кг. */
  hasOtherGoods: boolean;
  paymentKind: string | null | undefined;
  sourceId: string | null | undefined;
  deliveryMethod: string;
  addressId: string | null | undefined;
  addressKind: string | null;
  /** Позначка «адреса потребує уточнення» для Нової Пошти без збереженої адреси. */
  npAddressPending: boolean;
  /** Телефон отримувача після підстановки з адреси. */
  recipientPhone: string | null;
};

/** Перевірки нового замовлення з форми. Повідомлення кажуть, що саме заповнити. */
export function assertManualOrder(facts: ManualOrderFacts) {
  if (!(facts.kgSold > 0) && !facts.hasOtherGoods) {
    throw new ValidationError("Вкажіть кілограми льоду або додайте продаж боксів чи інший товар.");
  }
  if (!facts.paymentKind || facts.paymentKind === "unknown") {
    throw new ValidationError("Оберіть спосіб оплати.");
  }
  if (!facts.sourceId) throw new ValidationError("Оберіть джерело замовлення.");
  if (facts.deliveryMethod === "np") {
    assertNpAddress(facts, facts.npAddressPending);
    assertNpPhone(facts.recipientPhone);
  }
}

export type DeliveryFacts = {
  deliveryMethod: string;
  addressId: string | null;
  recipientPhone: string | null;
};

/**
 * Нова Пошта при зміні замовлення з форми (D260): адресу чи позначку вимагаємо, коли спосіб став
 * Новою Поштою або адресу змінили, телефон ще й тоді, коли змінили сам телефон. Замовлення без цих
 * даних (старі, чернетки з бота й сайту) редагуються далі, доки цих полів не чіпають.
 */
export function assertManualNpChange(
  before: DeliveryFacts,
  after: DeliveryFacts & NpAddressFacts,
  npAddressPending: boolean,
) {
  if (after.deliveryMethod !== "np") return;
  const addressChanged = before.deliveryMethod !== "np" || after.addressId !== before.addressId;
  if (addressChanged) assertNpAddress(after, npAddressPending);
  if (addressChanged || after.recipientPhone !== before.recipientPhone) {
    assertNpPhone(after.recipientPhone);
  }
}
