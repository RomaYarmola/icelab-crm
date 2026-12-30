import { isNpAddressKind } from "@/constants/clients";
import { parseDecimal, produceInputsChanged } from "@/utils/orderMath";
import type { OrderFormValues } from "./orderFormTypes";

/**
 * Залежності полів форми замовлення: які адреси годяться для способу отримання, що лишається в полях,
 * коли клієнта в наявному замовленні змінили, і коли там рахується нове «виготовити».
 */

type Address = { id: string; kind: string; isRemoved?: boolean };

/** Чи годиться збережена адреса для способу: Нова Пошта й своя доставка мають свої види адрес. */
function fitsMethod(kind: string, method: string): boolean {
  if (method === "np") return isNpAddressKind(kind);
  if (method === "our_delivery") return kind === "delivery";
  return true;
}

/**
 * Адреси для вибору. `savedId`: адреса, записана в замовленні, доки спосіб і клієнт ті самі; вона
 * лишається, навіть коли її вид не підходить чи її видалили з картки (старі замовлення редагуються
 * далі, D457).
 */
export function addressesFor<T extends Address>(
  addresses: T[],
  method: string,
  savedId: string,
): T[] {
  return addresses.filter((a) => (fitsMethod(a.kind, method) && !a.isRemoved) || a.id === savedId);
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
 * Власна доставка: адреса зі списку клієнта й разова адреса текстом замінюють одна одну (D306).
 * Вибрали адресу зі списку: текст зникає. Вписали текст: вибір зі списку знято. Так у замовленні
 * не лишається двох різних адрес, а цех і водій бачать те, що менеджер вибрав останнім. Для інших
 * способів поля незалежні: «Автобус» і «Інший» мають лише текст, Нова Пошта лише список.
 */
export function withPickedAddress(values: OrderFormValues, addressId: string): OrderFormValues {
  const own = values.deliveryMethod === "our_delivery";
  return { ...values, addressId, deliveryText: own && addressId ? "" : values.deliveryText };
}

/** Текст разової адреси вписано (див. `withPickedAddress`). Порожній текст вибір не чіпає. */
export function withAddressText(values: OrderFormValues, text: string): OrderFormValues {
  const own = values.deliveryMethod === "our_delivery";
  return { ...values, deliveryText: text, addressId: own && text.trim() ? "" : values.addressId };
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

/**
 * Що буде з «виготовити», коли зберегти зміну замовлення, не виправляючи його вручну: `unchanged`
 * (нічого, від чого воно залежить, не міняли), `kept` (міняли, але записане число не є підказкою) чи
 * `recalculated` (буде нова підказка). Порожні кг не зміна (сервер лишає записані), нечислові теж:
 * їх він не прийме.
 */
export function produceAfterEdit(input: {
  /** Чи записане число досі є підказкою. */
  suggested: boolean;
  savedClientId: string;
  saved: OrderFormValues;
  clientId: string;
  values: OrderFormValues;
}): "unchanged" | "kept" | "recalculated" {
  const inputs = (clientId: string, values: OrderFormValues) => ({
    clientId,
    kgSold: Number.isFinite(parseDecimal(values.kgSold)) ? values.kgSold : input.saved.kgSold,
    deliveryMethod: values.deliveryMethod,
    boxes: values.boxLines.map((line) => ({
      boxTypeId: line.boxTypeId,
      clientOwnBoxId: line.clientOwnBoxId,
      count: parseInt(line.count, 10),
    })),
  });
  // Кілька видів льоду (D269): додати, прибрати чи поміняти вид теж зміна.
  const iceKey = (values: OrderFormValues) =>
    values.extraIce.length === 0
      ? ""
      : JSON.stringify([
          [values.iceTypeId, parseDecimal(values.kgSold)],
          ...values.extraIce.map((line) => [line.iceTypeId, parseDecimal(line.kgSold)]),
        ]);
  const changed =
    iceKey(input.saved) !== iceKey(input.values) ||
    produceInputsChanged(
      inputs(input.savedClientId, input.saved),
      // «Змінити» біля клієнта без нового вибору: такої форми сервер не прийме.
      inputs(input.clientId || input.savedClientId, input.values),
    );
  if (!changed) return "unchanged";
  return input.suggested ? "recalculated" : "kept";
}
