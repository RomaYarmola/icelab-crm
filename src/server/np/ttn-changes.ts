import type { clientAddresses, orders, shipments } from "@/db/schema";
import { normalizeNpPhone } from "./shipment-rules";

/**
 * Що в замовленні змінили після створення ТТН (D425). Нова Пошта везе за даними накладної, тож
 * нова адреса чи вага в CRM нічого там не міняють: екран каже, що саме розійшлось. Дані, з якими
 * створено ТТН, лежать у `shipments.response_payload.order`; у накладних, створених раніше, їх немає,
 * і порівнюємо те, що записано в самій накладній.
 */

type Order = typeof orders.$inferSelect;
type Address = typeof clientAddresses.$inferSelect;
type Shipment = typeof shipments.$inferSelect;
type BoxLine = { boxTypeId: string | null; clientOwnBoxId: string | null; count: number };

export type TtnOrder = {
  /** Склад відправлення; у ТТН, створених до D438, його не записано. */
  locationId?: string;
  place: string;
  phone: string | null;
  name: string;
  kg: number;
  boxes: string;
  /** Розрахована вага: у самій накладній вона буває меншою через ліміт відділення (D355). */
  weightKg: number;
};

type Current = {
  order: Order;
  address: Address | null;
  boxLines: BoxLine[];
  params: { weightKg: number; seats: number };
};

/** Дані замовлення, які пішли в ТТН: записуємо їх разом із нею. */
export function ttnOrderOf({ order, address, boxLines, params }: Current): TtnOrder {
  const boxes = boxLines
    .map((line) => `${line.clientOwnBoxId ?? line.boxTypeId ?? ""}:${line.count}`)
    .sort();
  return {
    locationId: order.locationId,
    place: [
      address?.npCityRef,
      ...(order.npDeliveryKind === "courier"
        ? [address?.npStreetRef, address?.building, address?.flat]
        : [address?.npWarehouseRef]),
    ]
      .map((part) => part ?? "")
      .join("|"),
    phone: normalizeNpPhone(order.recipientPhone),
    name: (order.recipientName ?? "").toLowerCase().replace(/\s+/g, " ").trim(),
    kg: Number(order.kgToProduce),
    boxes: [order.boxCount, order.boxTypeId, order.clientOwnBoxId, ...boxes].join("|"),
    weightKg: params.weightKg,
  };
}

/** Накладну ще можна видалити й створити наново: посилку не передали. */
const isLive = (shipment: Shipment | null | undefined): shipment is Shipment =>
  Boolean(shipment?.npRef && shipment.status === "created");

/** Що розійшлось із ТТН, словами для екрана; порожньо, якщо все збігається чи посилку вже передали. */
export function ttnChanges(shipment: Shipment | null | undefined, current: Current): string[] {
  if (!isLive(shipment)) return [];
  const { order, address, params } = current;
  const changes: string[] = [];
  if (order.deliveryMethod !== "np") changes.push("спосіб доставки");

  const saved = (shipment.responsePayload as { order?: TtnOrder } | null)?.order;
  if (saved) {
    const now = ttnOrderOf(current);
    if (saved.locationId && now.locationId !== saved.locationId) changes.push("локація");
    if (order.deliveryMethod === "np" && now.place !== saved.place) changes.push("адреса");
    if (now.phone !== saved.phone || now.name !== saved.name) changes.push("отримувач");
    if (now.kg !== saved.kg || now.boxes !== saved.boxes) changes.push("вага чи місця");
    return changes;
  }

  const phone = (shipment.requestPayload as { RecipientsPhone?: string } | null)?.RecipientsPhone;
  if (
    order.deliveryMethod === "np" &&
    ((shipment.recipientCityRef ?? null) !== (address?.npCityRef ?? null) ||
      (shipment.recipientWarehouseRef ?? null) !== (address?.npWarehouseRef ?? null))
  ) {
    changes.push("адреса");
  }
  if (phone && phone !== normalizeNpPhone(order.recipientPhone)) changes.push("отримувач");
  // Меншу вагу в накладній міг поставити ліміт відділення, тож розбіжність лише тоді, коли більша.
  if (
    shipment.seats !== params.seats ||
    (shipment.weightKg !== null && Number(shipment.weightKg) > params.weightKg)
  ) {
    changes.push("вага чи місця");
  }
  return changes;
}

/** Чи вагу накладної зменшено до ліміту відділення (D355), а не змінено в замовленні потім. */
export function isWeightLimited(shipment: Shipment | null | undefined, current: Current): boolean {
  if (!shipment?.npRef || !shipment.weightKg) return false;
  const saved = (shipment.responsePayload as { order?: TtnOrder } | null)?.order;
  if (saved) return Number(shipment.weightKg) < saved.weightKg;
  // ТТН, створена до D425: інша кількість місць означає зміну замовлення, а не ліміт.
  return (
    shipment.seats === current.params.seats && Number(shipment.weightKg) < current.params.weightKg
  );
}
