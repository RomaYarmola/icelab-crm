import type { OrderStatus } from "@/constants/constants";
import { DEFAULT_PRODUCTION_SORT, type ProductionSortMode } from "@/constants/production";
import { parseDecimal } from "@/utils/orderMath";

/**
 * Правила екрана виробництва (D63, D65, D72): що входить у чергу, порядок карток, підсумок за типами
 * льоду, що відкриття екрана переводить у «У виробництві». Чисті функції без бази.
 */

/** Статуси, які бачить цех: підтверджені (чекають), у роботі, запаковані (готові до відправки). */
export const PRODUCTION_STATUSES = [
  "confirmed",
  "in_production",
  "packed",
] as const satisfies readonly OrderStatus[];

export type ProductionStatus = (typeof PRODUCTION_STATUSES)[number];

export const isProductionStatus = (status: OrderStatus): status is ProductionStatus =>
  (PRODUCTION_STATUSES as readonly string[]).includes(status);

/**
 * Відкриття екрана виробництва на сьогодні переводить підтверджені замовлення в «У виробництві»
 * (ТЗ 5.1, D72). Один перемикач: `false` лишає лише ручне «Розпочати».
 */
export const AUTO_START_IN_PRODUCTION = true;

/** Хто відкриттям екрана запускає виробництво: цех і старший локації. Власник і менеджер лише дивляться. */
export const AUTO_START_ROLES = ["production", "location_lead"] as const;

/** Початок вікна доставки в хвилинах від півночі: «10:00-14:00» дає 600, «9-11» дає 540, без часу `null`. */
export function windowStartMinutes(timeWindow: string | null | undefined): number | null {
  if (!timeWindow) return null;
  const match = timeWindow.match(/(\d{1,2})(?:[:.](\d{2}))?/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = match[2] ? Number(match[2]) : 0;
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

export type QueueSortable = {
  status: OrderStatus;
  /** Нове: цех ще не бачив замовлення (D65). */
  isNew: boolean;
  timeWindow: string | null;
  number: number | null;
};

const byWindowThenNumber = (a: QueueSortable, b: QueueSortable): number => {
  const first = windowStartMinutes(a.timeWindow);
  const second = windowStartMinutes(b.timeWindow);
  // Замовлення без вікна часу йдуть після тих, що мають вікно.
  if (first !== second) {
    if (first === null) return 1;
    if (second === null) return -1;
    return first - second;
  }
  return (a.number ?? 0) - (b.number ?? 0);
};

/**
 * Порядок карток (ТЗ 6.4, D63, D301). `new`: спершу нові, потім за вікном доставки, виконані внизу.
 * `time`: за початком вікна доставки чи самовивозу від раннього до пізнього, замовлення без часу
 * (Нова Пошта) після тих, що мають час, виконані внизу; «нове» порядок не змінює. Однаковий час: за
 * номером.
 */
export function sortProductionQueue<T extends QueueSortable>(
  cards: readonly T[],
  mode: ProductionSortMode = DEFAULT_PRODUCTION_SORT,
): T[] {
  const rank = (card: T) => {
    if (card.status === "packed") return 2;
    return mode === "new" && card.isNew ? 0 : 1;
  };
  return [...cards].sort((a, b) => rank(a) - rank(b) || byWindowThenNumber(a, b));
}

/** Нове замовлення: ще не бачене цехом і не запаковане. */
export function isNewForProduction(order: {
  status: OrderStatus;
  seenByProductionAt: Date | null;
}): boolean {
  return order.seenByProductionAt === null && order.status !== "packed";
}

export type SummarySource = {
  status: OrderStatus;
  iceTypeId: string | null;
  iceTypeName: string | null;
  kgToProduce: string | number;
  /** Рядки льоду, коли видів кілька (D269): тоді рахуємо за ними, а не за полями замовлення. */
  iceLines?: {
    iceTypeId: string | null;
    iceTypeName: string | null;
    kgToProduce: string | number;
  }[];
};

export type IceSummary = {
  iceTypeId: string | null;
  iceTypeName: string;
  /** Усього на день, кг. */
  kgPlanned: number;
  /** Ще не запаковано, кг. */
  kgLeft: number;
  orders: number;
};

export type ProductionSummary = {
  byIce: IceSummary[];
  /** Скільки замовлень ще не розпочато («Підтверджено»). */
  notStarted: number;
  /** Скільки замовлень не запаковано. */
  notPacked: number;
};

const GRAMS = 1000;

/** Підсумок за типами льоду: скільки кг виготовити на день (цілими грамами, без дробових помилок). */
export function summarizeProduction(cards: readonly SummarySource[]): ProductionSummary {
  const groups = new Map<
    string,
    {
      source: Pick<SummarySource, "iceTypeId" | "iceTypeName">;
      total: number;
      left: number;
      n: number;
    }
  >();
  let notStarted = 0;
  let notPacked = 0;
  for (const card of cards) {
    if (!isProductionStatus(card.status)) continue;
    if (card.status !== "packed") notPacked += 1;
    if (card.status === "confirmed") notStarted += 1;
    const lines = card.iceLines && card.iceLines.length > 1 ? card.iceLines : [card];
    for (const line of lines) {
      const grams = Math.round(parseDecimal(line.kgToProduce) * GRAMS);
      // Замовлення без льоду (лише інші товари): виробляти нема чого, плитки «0 кг» не робимо.
      if (line.iceTypeId === null && grams === 0) continue;
      const key = line.iceTypeId ?? "";
      const group = groups.get(key) ?? { source: line, total: 0, left: 0, n: 0 };
      group.total += grams;
      group.n += 1;
      if (card.status !== "packed") group.left += grams;
      groups.set(key, group);
    }
  }
  const byIce = [...groups.values()]
    .map((group) => ({
      iceTypeId: group.source.iceTypeId,
      iceTypeName: group.source.iceTypeName ?? "Без типу льоду",
      kgPlanned: group.total / GRAMS,
      kgLeft: group.left / GRAMS,
      orders: group.n,
    }))
    .sort((a, b) => a.iceTypeName.localeCompare(b.iceTypeName, "uk", { numeric: true }));
  return { byIce, notStarted, notPacked };
}

/**
 * Які замовлення відкриття екрана переводить у «У виробництві» (D72): підтверджені, на сьогодні, і
 * лише коли екран відкрив цех чи старший локації.
 */
export function ordersToAutoStart<T extends { id: string; status: OrderStatus; orderDate: string }>(
  orders: readonly T[],
  today: string,
  role: string,
): T[] {
  if (!AUTO_START_IN_PRODUCTION) return [];
  if (!(AUTO_START_ROLES as readonly string[]).includes(role)) return [];
  return orders.filter((order) => order.status === "confirmed" && order.orderDate === today);
}

// ---------------------------------------------------------------------------------------------
// «Куди» на картці цеху (ТЗ 6.4)
// ---------------------------------------------------------------------------------------------

export type DeliveryPlaceSource = {
  deliveryMethod: "pickup" | "our_delivery" | "np" | "bus" | "other";
  /** Вільний текст з замовлення (для архіву й нестандартних випадків). */
  deliveryText: string | null;
  address: {
    cityText: string | null;
    addressText: string | null;
    npWarehouseNumber: string | null;
  } | null;
};

/**
 * Нова Пошта й власна доставка: збережена адреса клієнта це свідомий вибір менеджера, а вільний текст
 * міг лишитися від заявки з бота чи сайту («Київ, відділення № 63») і застаріти, коли спосіб чи адресу
 * змінили (D300). У цих способів перевага в збереженої адреси, вільний текст лише коли адреси немає.
 * Форма для власної доставки (D306) дає разову адресу текстом і не лишає разом із нею адреси зі
 * списку, тож текст там є, лише коли адреси немає. Для «Автобуса» й «Іншого» текст видно у формі, там
 * перевага в нього.
 */
const usesSavedAddress = (method: DeliveryPlaceSource["deliveryMethod"]) =>
  method === "np" || method === "our_delivery";

/**
 * Збережена адреса клієнта текстом: місто, для Нової Пошти «відділення №N», далі адреса (вулиця,
 * будинок). `null`, коли адреси немає чи вона порожня.
 */
function savedAddressText(source: DeliveryPlaceSource): string | null {
  const { address } = source;
  if (!address) return null;
  const parts: string[] = [];
  if (address.cityText?.trim()) parts.push(address.cityText.trim());
  if (source.deliveryMethod === "np" && address.npWarehouseNumber?.trim()) {
    parts.push(`відділення №${address.npWarehouseNumber.trim()}`);
  }
  if (address.addressText?.trim()) parts.push(address.addressText.trim());
  return parts.length > 0 ? parts.join(", ") : null;
}

/**
 * Куди їде замовлення текстом: адреса з картки клієнта чи вільний текст замовлення, що з них головне
 * за способом (див. `usesSavedAddress`). `null` для самовивозу й коли нічого не вказано. Цим
 * користуються цех, водій і список у боті, щоб вони не розходилися.
 */
export function describePlaceText(source: DeliveryPlaceSource): string | null {
  if (source.deliveryMethod === "pickup") return null;
  const free = source.deliveryText?.trim() || null;
  const saved = savedAddressText(source);
  return usesSavedAddress(source.deliveryMethod) ? (saved ?? free) : (free ?? saved);
}

/**
 * Що шукати на карті (D118): адреса доставки з містом, для Нової Пошти «відділення №N» з містом.
 * Самовивіз і замовлення без адреси дають `null`: кнопок карти там немає. Збережена адреса
 * Нової Пошти й власної доставки головніша за вільний текст (D300).
 */
export function describeMapQuery(source: DeliveryPlaceSource): string | null {
  if (source.deliveryMethod === "pickup") return null;
  const city = source.address?.cityText?.trim() ?? "";
  const free = source.deliveryText?.trim() ?? "";
  const street = source.address?.addressText?.trim() ?? "";
  // Вільний текст лише коли адреси немає: застарілий текст не має перебивати збережену адресу.
  const detail =
    usesSavedAddress(source.deliveryMethod) && source.address ? street : free || street;
  const parts: string[] = [];
  if (source.deliveryMethod === "np") {
    const warehouse = source.address?.npWarehouseNumber?.trim();
    if (!warehouse && !detail && !city) return null;
    parts.push("Нова Пошта");
    if (warehouse) parts.push(`відділення №${warehouse}`);
    if (detail) parts.push(detail);
    if (city && !detail.includes(city)) parts.push(city);
  } else {
    if (!detail) return null;
    parts.push(detail);
    if (city && !detail.includes(city)) parts.push(city);
  }
  return parts.join(", ");
}

/**
 * Куди їде замовлення: «Самовивіз», для Нової Пошти місто й відділення, для доставки адреса. Телефон
 * отримувача цеху показуємо окремим рядком із кнопкою дзвінка (D118).
 */
export function describeDeliveryPlace(source: DeliveryPlaceSource): string {
  if (source.deliveryMethod === "pickup") return "Самовивіз";
  return describePlaceText(source) ?? "Адресу не вказано";
}
