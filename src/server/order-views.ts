import type { OrderStatus } from "@/constants/constants";
import type { orderItems, orderPriceChanges, orderStatusHistory, orders } from "@/db/schema";
import { kopecksToUah, toKopecks } from "./cash-rules";
import { type OrderItemView, type OrderView, toOrderItemView, toOrderView } from "./dto";
import type { MoneyReceived } from "./order-received";
import { can, isLvivLead, roleOf, type Subject, type UserRole } from "./permissions";

/**
 * Подання замовлень для відповідей сервера (B5). Поля беремо за списком дозволених у `dto.ts`: ціни
 * й суми лише ролям з правом `order_money` (власник, менеджер, бухгалтер), внутрішній коментар
 * лише власнику й менеджеру. Старший локації і виробництво грошей не отримують ніде: ні в списку,
 * ні в картці, ні в позиціях, ні в історії змін ціни.
 */

type OrderRow = typeof orders.$inferSelect;
type OrderItemRow = typeof orderItems.$inferSelect;
type HistoryRow = typeof orderStatusHistory.$inferSelect;
type PriceChangeRow = typeof orderPriceChanges.$inferSelect;

/**
 * Стан оплати для ролі, що приймає готівку, але сум замовлення не бачить (старший локації, D377):
 * при видачі треба знати, чи клієнт уже заплатив. `cashDue` (скільки ще взяти) є лише для готівки,
 * цю суму роль і так бачить на «Готівці» (D68).
 */
export type PayMark = {
  state: "paid" | "partial" | "unpaid";
  kind: OrderRow["paymentKind"];
  cashDue?: string;
};

/** Замовлення, по яких гроші ще чекаємо: «не оплачено» чернетці чи скасованому не потрібне. */
const AWAITING_MONEY: readonly OrderStatus[] = ["confirmed", "in_production", "packed", "shipped"];

/** Чи віддавати ролі `payMark`: готівку читає, а суми замовлень закриті. */
export const seesPayMark = (role: UserRole): boolean =>
  can(role, "order_cash", "read") && !can(role, "order_money", "read");

/**
 * Чи показувати стан оплати саме цього замовлення. Старшому у Львові він потрібен лише там, де гроші
 * беруть при видачі: самовивіз з оплатою на ФОП чи готівкою (D454).
 */
export const showsPayState = (
  viewer: Subject,
  order: Pick<OrderRow, "deliveryMethod" | "paymentKind">,
): boolean =>
  !isLvivLead(viewer) ||
  (order.deliveryMethod === "pickup" &&
    (order.paymentKind === "fop" || order.paymentKind === "cash"));

export function toPayMark(
  order: Pick<OrderRow, "status" | "total" | "paymentKind">,
  received?: MoneyReceived,
): PayMark | undefined {
  const awaiting = AWAITING_MONEY.includes(order.status);
  const total = toKopecks(order.total);
  if (!received && (!awaiting || total === 0)) return undefined;
  const state = received ? (received.full ? "paid" : "partial") : "unpaid";
  const mark: PayMark = { state, kind: order.paymentKind };
  if (state !== "paid" && awaiting && order.paymentKind === "cash") {
    mark.cashDue = kopecksToUah(total - toKopecks(received?.amount ?? 0));
  }
  return mark;
}

/**
 * Чи показувати «Відправлено» поруч з «Оплачено» і «Закрито» (D405). Ці статуси про гроші й
 * заступають «Відправлено», а час відправлення (`shipped_at`) лишається. В архівних замовленнях
 * його немає, тож немає й мітки.
 */
export const isShippedBeforePaid = (order: Pick<OrderRow, "status" | "shippedAt">): boolean =>
  (order.status === "paid" || order.status === "closed") && order.shippedAt !== null;

/** Рядок списку замовлень. Сума лише для ролей з правом на гроші. */
export type OrderListItem = {
  id: string;
  number: number | null;
  clientId: string;
  clientCode: string;
  clientName: string;
  locationId: string;
  locationName: string;
  status: OrderStatus;
  orderDate: string;
  iceTypeName: string | null;
  kgSold: string;
  kgToProduce: string;
  deliveryMethod: OrderRow["deliveryMethod"];
  /** Створене за графіком (D292). */
  isScheduled?: true;
  /** Оплачене чи закрите, і вже відправлене (D405): друга мітка поруч зі статусом. */
  isShipped?: true;
  total?: string;
  /** Гроші вже є, а замовлення ще не «Оплачено» (D295). Лише для ролей з правом на суми. */
  moneyReceived?: MoneyReceived;
  /** Стан оплати без суми замовлення (D377): лише старшому локації. */
  payMark?: PayMark;
};

export type OrderListNames = {
  clientCode: string;
  clientName: string;
  locationName: string;
  iceTypeName: string | null;
};

export function toOrderListItem(
  row: OrderRow,
  names: OrderListNames,
  viewer: Subject,
  moneyReceived?: MoneyReceived,
): OrderListItem {
  const role = roleOf(viewer);
  const item: OrderListItem = {
    id: row.id,
    number: row.number,
    clientId: row.clientId,
    clientCode: names.clientCode,
    clientName: names.clientName,
    locationId: row.locationId,
    locationName: names.locationName,
    status: row.status,
    orderDate: row.orderDate,
    iceTypeName: names.iceTypeName,
    kgSold: row.kgSold,
    kgToProduce: row.kgToProduce,
    deliveryMethod: row.deliveryMethod,
  };
  // Саме замовлення, з якого зроблено графік, дати графіка не має й позначки теж.
  if (row.scheduleDate) item.isScheduled = true;
  if (isShippedBeforePaid(row)) item.isShipped = true;
  if (can(role, "order_money", "read")) {
    item.total = row.total;
    if (moneyReceived) item.moneyReceived = moneyReceived;
  } else if (seesPayMark(role) && showsPayState(viewer, row)) {
    const mark = toPayMark(row, moneyReceived);
    if (mark) item.payMark = mark;
  }
  return item;
}

/** Запис історії статусів: хто, коли, що змінив і чому. Грошей тут немає. */
export type OrderHistoryItem = {
  id: string;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  changedAt: Date;
  changedByName: string | null;
  note: string | null;
};

export function toOrderHistoryItem(
  row: HistoryRow,
  changedByName: string | null,
): OrderHistoryItem {
  return {
    id: row.id,
    fromStatus: row.fromStatus,
    toStatus: row.toStatus,
    changedAt: row.changedAt,
    changedByName,
    note: row.note,
  };
}

/** Зміна ціни підтвердженого замовлення. Гроші: лише для ролей з правом на суми. */
export type PriceChangeView = {
  id: string;
  oldPrice: string;
  newPrice: string;
  note: string;
  changedAt: Date;
  changedByName: string | null;
};

export function toPriceChangeView(
  row: PriceChangeRow,
  changedByName: string | null,
): PriceChangeView {
  return {
    id: row.id,
    oldPrice: row.oldPrice,
    newPrice: row.newPrice,
    note: row.note,
    changedAt: row.changedAt,
    changedByName,
  };
}

/** Один вид льоду на картці замовлення (D269). Ціна лише тим, хто бачить гроші. */
export type OrderIceLineView = {
  itemId: string | null;
  iceTypeId: string | null;
  iceTypeName: string | null;
  kgSold: string;
  kgToProduce: string;
  price?: string;
};

/** Імена зі зв'язаних довідників (їх додає запит, у замовленні лише ідентифікатори). */
export type OrderNames = OrderListNames & {
  /** Рядки льоду: щонайменше один (D269). */
  iceLines: (OrderIceLineView & { priceManual: boolean })[];
  sourceName: string | null;
  boxTypeName: string | null;
  /** Тара рядками: що й скільки (20.11.2026); порожньо, якщо тари немає. */
  boxLines: {
    name: string;
    count: number;
    boxTypeId: string | null;
    clientOwnBoxId: string | null;
    isClient: boolean;
  }[];
  /** Адреса клієнта, вибрана в замовленні, одним рядком. */
  addressText: string | null;
  /** Отримувач-юридична особа з вибраної адреси (D307): назва й ЄДРПОУ. */
  recipientCompany: string | null;
  recipientEdrpou: string | null;
};

/** Картка замовлення: поля за роллю, імена довідників, позиції, історія, зміни ціни за правом. */
export type OrderCardView = OrderView &
  Omit<OrderNames, "iceLines"> & {
    iceLines: OrderIceLineView[];
    items: OrderItemView[];
    history: OrderHistoryItem[];
    /** Як у рядку списку (D405). */
    isShipped?: true;
    /** Є лише у ролей з правом на гроші. */
    priceChanges?: PriceChangeView[];
    /** Як у рядку списку (D295): лише для ролей з правом на суми. */
    moneyReceived?: MoneyReceived;
    /** Стан оплати без суми замовлення (D377): лише старшому локації. */
    payMark?: PayMark;
    /** Застава за орендовані бокси (D365): лише ролям з правом на суми й лише коли вона є. */
    deposit?: OrderDepositView;
  };

/** Застава замовлення: сума, чим закінчилась (`null` — ще в нас), коли й примітка. */
export type OrderDepositView = {
  amount: string;
  outcome: "returned" | "kept" | null;
  settledOn: string | null;
  note: string | null;
};

export function toOrderCardView(
  order: OrderRow,
  names: OrderNames,
  items: OrderItemRow[],
  history: OrderHistoryItem[],
  priceChanges: PriceChangeView[] | null,
  viewer: Subject,
  moneyReceived?: MoneyReceived,
): OrderCardView {
  const role = roleOf(viewer);
  const sawMoney = can(role, "order_money", "read");
  const view: OrderCardView = {
    ...toOrderView(order, role),
    ...names,
    // Лише перелічені поля: ціну й «вручну» ролям без грошей не віддаємо.
    iceLines: names.iceLines.map(
      ({ itemId, iceTypeId, iceTypeName, kgSold, kgToProduce, price }) => ({
        itemId,
        iceTypeId,
        iceTypeName,
        kgSold,
        kgToProduce,
        ...(sawMoney ? { price } : {}),
      }),
    ),
    items: items.map((item) => toOrderItemView(item, role)),
    history,
  };
  if (isShippedBeforePaid(order)) view.isShipped = true;
  // Подвійний захист: зміни ціни додаємо лише коли роль має право, навіть якщо їх передали.
  if (priceChanges && can(role, "order_money", "read")) view.priceChanges = priceChanges;
  if (moneyReceived && sawMoney) view.moneyReceived = moneyReceived;
  if (seesPayMark(role) && showsPayState(viewer, order)) {
    const mark = toPayMark(order, moneyReceived);
    if (mark) view.payMark = mark;
  }
  return view;
}
