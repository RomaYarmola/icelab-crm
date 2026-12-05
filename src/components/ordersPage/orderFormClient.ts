import { isNpAddressKind } from "@/constants/clients";
import type { OrderFormValues } from "./orderFormTypes";

/**
 * Залежності полів форми замовлення від клієнта й способу отримання: які адреси годяться і що
 * лишається в полях, коли клієнта в наявному замовленні змінили.
 */

type Address = { id: string; kind: string };

/** Чи годиться збережена адреса для способу: Нова Пошта й своя доставка мають свої види адрес. */
function fitsMethod(kind: string, method: string): boolean {
  if (method === "np") return isNpAddressKind(kind);
  if (method === "our_delivery") return kind === "delivery";
  return true;
}

/**
 * Адреси для вибору. `savedId`: адреса, записана в замовленні, доки спосіб і клієнт ті самі; вона
 * лишається, навіть коли її вид не підходить (старі замовлення редагуються далі).
 */
export function addressesFor<T extends Address>(
  addresses: T[],
  method: string,
  savedId: string,
): T[] {
  return addresses.filter((a) => fitsMethod(a.kind, method) || a.id === savedId);
}

/** Вибрана адреса: яку вибрали під інший спосіб, ту знімаємо. */
export function selectedAddressId(
  addresses: Address[],
  shown: Address[],
  pickedId: string,
): string {
  const misfit = addresses.some((a) => a.id === pickedId) && !shown.some((a) => a.id === pickedId);
  return misfit ? "" : pickedId;
}

/**
 * Поля після вибору іншого клієнта: адреса й власні бокси належали попередньому, тож прибираємо їх.
 * `saved`: записане в замовленні, коли повернулись до його клієнта: тоді адреса й бокси повертаються.
 */
export function fieldsForClient(
  current: OrderFormValues,
  saved: OrderFormValues | null,
): OrderFormValues {
  const boxLines = [
    ...current.boxLines.filter((line) => line.owner !== "client"),
    ...(saved?.boxLines.filter((line) => line.owner === "client") ?? []),
  ].map((line, index) => ({ ...line, key: index + 1 }));
  return { ...current, addressId: saved?.addressId ?? "", boxLines };
}
