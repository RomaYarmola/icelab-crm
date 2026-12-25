import { ORDER_STATUS_LABELS, type OrderStatus } from "@/constants/constants";
import { canChargeDelivery } from "@/constants/orders";
import { formatIsoDate } from "@/utils/isoDate";
import type { CreateOrderInput, UpdateOrderInput } from "../orders";
import type { DraftBuild } from "./draft";
import type { ParseResult } from "./schema";

/**
 * Що в чернетці переписує змінене повідомлення (D145): лише те, що змінилось у самому повідомленні
 * проти попереднього розбору. Решту, зокрема виправлене чи додане менеджером у CRM, правка не чіпає.
 * Клієнта визначає `buildDraft` (правило про клієнта чернетки).
 */

export const KG_TO_PRODUCE_GONE_NOTE =
  "У повідомленні більше немає, скільки виготовити: перевірте це поле.";
export const ADDRESS_KEPT_NOTE =
  "У повідомленні змінилась доставка, а в чернетці вибрана адреса клієнта: перевірте її.";
export const DELIVERY_PRICE_SKIPPED_NOTE =
  "Платну доставку з повідомлення не додано: спосіб доставки в чернетці її не передбачає.";

/** Інше замовлення з того самого повідомлення (інший день). */
export type OtherOrder = {
  number: number | null;
  orderDate: string;
  kgSold: string;
  status: OrderStatus;
  deletedAt: Date | null;
};

/**
 * Інші замовлення з повідомлення поіменно, зі станом (D273): правка їх не переписує, тож менеджер має
 * знати, які саме перевірити. Скасовані й відхилені не називаємо; `null`, коли називати нічого.
 */
export function listOtherOrders(others: OtherOrder[]): string | null {
  const live = others.filter((order) => !order.deletedAt && order.status !== "cancelled");
  if (live.length === 0) return null;
  return live
    .map((order) => {
      const kg = Number(order.kgSold);
      const what = [
        `№ ${order.number ?? "—"} на ${formatIsoDate(order.orderDate)}`,
        kg > 0 ? `${kg.toLocaleString("uk-UA")} кг` : null,
      ];
      return `${what.filter(Boolean).join(", ")} (${ORDER_STATUS_LABELS[order.status].toLowerCase()})`;
    })
    .join("; ");
}

type Side = { parsed: ParseResult; draft: DraftBuild };

type Context = {
  /** Попередній розбір; `null`, коли його в чернетці не записано: тоді переписуємо все назване. */
  before: Side | null;
  after: Side;
  /** Чернетка, як вона є зараз. */
  order: {
    clientId: string;
    deliveryMethod: string;
    /** Збережена адреса, вибрана в чернетці. */
    addressId: string | null;
    recipientPhone: string | null;
    isPlaceholder: boolean;
    /** Адреса, яку бот узяв за назвою з тексту минулого разу (D305): її повторний збіг не затирає вибір менеджера. */
    botAddressId?: string | null;
  };
  /** Інші замовлення з цього повідомлення (інші дні): правка їх не переписує. */
  others: OtherOrder[];
};

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Поля, що завжди є в розборі: без попереднього переписуються всі. */
const PLAIN_FIELDS = [
  "orderDate",
  "iceTypeId",
  "kgSold",
  "deliveryMethod",
  "deliveryText",
  "timeWindow",
  "recipientName",
  "recipientPhone",
  "comment",
] as const;

/** Тара йде разом: вид, кількість і чия вона. */
const BOX_FIELDS = ["boxTypeId", "boxCount", "boxOwnership"] as const;

export function patchFromEdit({ before, after, order, others }: Context): {
  patch: UpdateOrderInput;
  notes: string[];
} {
  const next = after.draft.input;
  const prev: CreateOrderInput | null = before?.draft.input ?? null;
  const differs = (key: keyof CreateOrderInput) => !prev || !same(prev[key], next[key]);
  /** Необов'язкове поле (позиції, доставка): без попереднього розбору чіпаємо лише назване. */
  const listed = (key: keyof CreateOrderInput) =>
    prev ? !same(prev[key], next[key]) : next[key] !== undefined;

  const notes: string[] = [];
  const patch: Record<string, unknown> = {
    clientId: next.clientId,
    // Інший клієнт: адреса в чернетці належала попередньому, і з нею правка не застосується.
    addressId: next.clientId === order.clientId ? undefined : null,
  };
  for (const key of PLAIN_FIELDS) if (differs(key)) patch[key] = next[key];
  const toNp = next.deliveryMethod === "np";
  /** Адресу Нової Пошти в чернетку поставив бот: менеджер її не міняв (D403). */
  const botNpAddress =
    prev?.deliveryMethod === "np" &&
    order.addressId !== null &&
    order.addressId === (order.botAddressId ?? null);
  // Адреса, названа в тексті за назвою з картки клієнта (D305), міняється разом із повідомленням.
  if (
    !toNp &&
    next.clientId === order.clientId &&
    next.addressId !== undefined &&
    next.addressId !== (order.botAddressId ?? null)
  ) {
    patch.addressId = next.addressId;
  }
  if (next.clientId === order.clientId) {
    const free = order.addressId === null || botNpAddress;
    if (toNp && next.addressId && free && next.addressId !== order.addressId) {
      patch.addressId = next.addressId;
      patch.deliveryText = next.deliveryText;
    } else if (botNpAddress && !next.addressId) patch.addressId = null;
  }
  // Контакт клієнта замість неназваного отримувача не затирає того, кого вписав менеджер (D403).
  const fromContact =
    after.draft.recipientIsContact ||
    (before?.draft.recipientIsContact === true && !next.recipientPhone);
  const recipientKept = !botNpAddress && order.recipientPhone !== (prev?.recipientPhone ?? null);
  // Отримувач збережеться з вибраної адреси, якщо в тексті його немає.
  const fromAddress = Boolean(patch.addressId) && toNp;
  if (fromContact && recipientKept && next.clientId === order.clientId) {
    delete patch.recipientName;
    delete patch.recipientPhone;
  } else if (fromAddress) {
    if (!next.recipientName) delete patch.recipientName;
    if (!next.recipientPhone) delete patch.recipientPhone;
  }
  if (BOX_FIELDS.some(differs)) for (const key of BOX_FIELDS) patch[key] = next[key];
  // Коли в тексті способу оплати немає, не чіпаємо той, що вже в чернетці: назад у «Не вказано»
  // його не повертають (D258). Звичний спосіб клієнта (D293) замінює чернетковий лише тоді, коли
  // виправлене повідомлення назвало іншого клієнта.
  const paymentNamed = after.parsed.payment_hint !== null || next.clientId !== order.clientId;
  if (paymentNamed && differs("paymentKind") && next.paymentKind !== "unknown")
    patch.paymentKind = next.paymentKind;

  if (listed("extraIce")) patch.extraIce = next.extraIce ?? [];
  if (listed("boxSales")) patch.boxSales = next.boxSales ?? [];
  if (listed("products")) patch.products = next.products ?? [];
  if (listed("kgToProduce")) {
    if (next.kgToProduce !== undefined) patch.kgToProduce = next.kgToProduce;
    else notes.push(KG_TO_PRODUCE_GONE_NOTE);
  }
  if (listed("deliveryPrice")) {
    const method = (patch.deliveryMethod as string | undefined) ?? order.deliveryMethod;
    if (next.deliveryPrice === undefined) patch.deliveryPrice = null;
    else if (canChargeDelivery(method)) patch.deliveryPrice = next.deliveryPrice;
    else notes.push(DELIVERY_PRICE_SKIPPED_NOTE);
  }
  // Вид відправки Новою Поштою лише коли його названо: інакше `buildDraft` ставить «відділення».
  if (after.parsed.delivery.np_kind && differs("npDeliveryKind")) {
    patch.npDeliveryKind = next.npDeliveryKind;
  }
  // Ціна з повідомлення діє тільки для нового клієнта (D161).
  if (before && !same(before.parsed.price_per_kg, after.parsed.price_per_kg)) {
    if (next.price !== undefined) patch.price = next.price;
  }
  // Ціна нового клієнта, взята з повідомлення, більше не діє (її прибрали з тексту чи клієнт уже
  // справжній): повертаємось до прайсу.
  if (order.isPlaceholder && prev?.price !== undefined && next.price === undefined) {
    patch.price = null;
  }
  // Збережену адресу вибрав менеджер: її не знімаємо, але про зміну доставки в тексті кажемо.
  if (
    order.addressId !== null &&
    patch.addressId === undefined &&
    next.clientId === order.clientId &&
    (differs("deliveryText") || differs("deliveryMethod"))
  ) {
    notes.push(ADDRESS_KEPT_NOTE);
  }
  const rest = listOtherOrders(others);
  if (rest) {
    notes.push(
      `Інші замовлення з цього повідомлення не змінено: ${rest}. Якщо треба, змініть у CRM.`,
    );
  }
  return { patch: patch as UpdateOrderInput, notes };
}
