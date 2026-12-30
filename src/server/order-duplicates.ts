import { type BoxLine, loadOrderBoxLines } from "./order-boxes";
import { loadOrderIceLines } from "./order-ice";
import { and, asc, desc, eq, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import { clientAddresses, orderItems, orders, products } from "@/db/schema";
import type { OrderStatus } from "@/constants/constants";
import type { AnyPgDatabase } from "@/db/types";
import { isIsoDate } from "@/utils/isoDate";
import { lineAmount, parseDecimal, sumAmounts } from "@/utils/orderMath";
import { parseInput } from "./errors";
import { type AppUser, requirePermission, requireRole } from "./guards";
import { DEPOSIT_PRODUCT_CODE } from "./order-box-deposit";

/**
 * Дублі замовлень і «як минулого разу» (D56, D57). Обидві функції для тих, хто створює замовлення
 * (власник, менеджер): вони лише підказують, нічого не зберігають.
 */

const uuid = z.uuid("Некоректний ідентифікатор.");
const DUPLICATES_LIMIT = 5;

export type DuplicateOrder = {
  id: string;
  number: number | null;
  status: OrderStatus;
  orderDate: string;
  kgSold: string;
  locationId: string;
};

/**
 * Схожі замовлення (D56): той самий клієнт, та сама дата виконання й той самий тип льоду, не
 * скасовані й не видалені. `excludeId` це саме замовлення, яке перевіряємо (щоб воно не знайшло
 * себе). Збереження не блокуємо: це лише підказка.
 */
export async function findDuplicateOrders(
  db: AnyPgDatabase,
  actor: AppUser,
  input: { clientId: string; orderDate: string; iceTypeId?: string | null; excludeId?: string },
): Promise<DuplicateOrder[]> {
  requirePermission(actor, "orders", "write", { anyLocation: true });
  requireRole(actor, "owner", "manager");
  const clientId = parseInput(uuid, input.clientId);
  const orderDate = parseInput(
    z.string().refine(isIsoDate, "Вкажіть дату замовлення."),
    input.orderDate,
  );
  const iceTypeId = input.iceTypeId ? parseInput(uuid, input.iceTypeId) : null;

  return db
    .select({
      id: orders.id,
      number: orders.number,
      status: orders.status,
      orderDate: orders.orderDate,
      kgSold: orders.kgSold,
      locationId: orders.locationId,
    })
    .from(orders)
    .where(
      and(
        eq(orders.clientId, clientId),
        eq(orders.orderDate, orderDate),
        iceTypeId ? eq(orders.iceTypeId, iceTypeId) : isNull(orders.iceTypeId),
        ne(orders.status, "cancelled"),
        isNull(orders.deletedAt),
        input.excludeId ? ne(orders.id, parseInput(uuid, input.excludeId)) : undefined,
      ),
    )
    .orderBy(desc(orders.number))
    .limit(DUPLICATES_LIMIT);
}

export type OrderTemplate = {
  fromOrderId: string;
  fromNumber: number | null;
  locationId: string;
  iceTypeId: string | null;
  kgSold: string;
  /** Інші види льоду, крім першого (D269). */
  extraIce: { iceTypeId: string; kgSold: string }[];
  sourceId: string | null;
  deliveryMethod: typeof orders.$inferSelect.deliveryMethod;
  npPayer: typeof orders.$inferSelect.npPayer;
  /** Платна доставка, грн: прайсу на неї немає, тож сума та сама (D422). */
  deliveryPrice: string | null;
  addressId: string | null;
  deliveryText: string | null;
  timeWindow: string | null;
  recipientName: string | null;
  recipientPhone: string | null;
  boxTypeId: string | null;
  boxCount: number;
  /** Тара рядками (20.11.2026). */
  boxLines: BoxLine[];
  boxOwnership: typeof orders.$inferSelect.boxOwnership;
  paymentKind: typeof orders.$inferSelect.paymentKind;
  /** Види наших боксів, які були в оренді: суму форма рахує за клієнтом і прайсом. */
  rentedBoxTypeIds: string[];
  /** Бокси на продаж і товари без цін: ціни за чинним прайсом (D57). */
  boxSales: { boxTypeId: string; qty: string; title: string }[];
  products: { code: string; qty: string; title: string }[];
  /** Позиції, для яких у формі немає поля: лише назви, щоб менеджер додав їх сам. */
  otherItems: string[];
};

/** Адреса минулого замовлення, якщо її не видалили з картки (D457): інакше форма візьме типову. */
async function activeAddressId(db: AnyPgDatabase, id: string | null): Promise<string | null> {
  if (!id) return null;
  const [row] = await db
    .select({ id: clientAddresses.id })
    .from(clientAddresses)
    .where(and(eq(clientAddresses.id, id), isNull(clientAddresses.removedAt)))
    .limit(1);
  return row?.id ?? null;
}

/**
 * «Як минулого разу» (D57): дані останнього не скасованого замовлення клієнта для нового замовлення.
 * Дата й ціни не копіюються: дата нова, ціни за чинним прайсом, «виготовити» рахується заново.
 * `null`, якщо в клієнта ще не було замовлень.
 */
export async function repeatLastOrder(
  db: AnyPgDatabase,
  actor: AppUser,
  clientId: string,
): Promise<OrderTemplate | null> {
  requirePermission(actor, "orders", "write", { anyLocation: true });
  requireRole(actor, "owner", "manager");
  const id = parseInput(uuid, clientId);

  const [last] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.clientId, id), ne(orders.status, "cancelled"), isNull(orders.deletedAt)))
    .orderBy(desc(orders.orderDate), desc(orders.createdAt))
    .limit(1);
  if (!last) return null;

  const items = await db
    .select({ item: orderItems, code: products.code })
    .from(orderItems)
    .leftJoin(products, eq(products.id, orderItems.productId))
    .where(eq(orderItems.orderId, last.id))
    .orderBy(asc(orderItems.createdAt));
  const other = items.filter(({ item }) => item.kind === "other");
  const delivery = sumAmounts(
    items.flatMap(({ item }) =>
      item.kind === "delivery"
        ? [lineAmount(parseDecimal(item.qty), parseDecimal(item.price))]
        : [],
    ),
  );

  const [mainIce, ...moreIce] = await loadOrderIceLines(db, last);

  return {
    fromOrderId: last.id,
    fromNumber: last.number,
    locationId: last.locationId,
    iceTypeId: last.iceTypeId,
    kgSold: mainIce!.kgSold,
    extraIce: moreIce.map((line) => ({ iceTypeId: line.iceTypeId!, kgSold: line.kgSold })),
    sourceId: last.sourceId,
    deliveryMethod: last.deliveryMethod,
    npPayer: last.npPayer,
    deliveryPrice: parseDecimal(delivery) > 0 ? delivery : null,
    addressId: await activeAddressId(db, last.addressId),
    deliveryText: last.deliveryText,
    timeWindow: last.timeWindow,
    recipientName: last.recipientName,
    recipientPhone: last.recipientPhone,
    boxTypeId: last.boxTypeId,
    boxCount: last.boxCount,
    boxLines: await loadOrderBoxLines(db, last.id),
    boxOwnership: last.boxOwnership,
    paymentKind: last.paymentKind,
    // Оренда бокса: позиція «Інше» з видом бокса й без товару (D268).
    rentedBoxTypeIds: other.flatMap(({ item, code }) =>
      !code && item.boxTypeId ? [item.boxTypeId] : [],
    ),
    boxSales: items.flatMap(({ item }) =>
      item.kind === "box_sale" && item.boxTypeId
        ? [{ boxTypeId: item.boxTypeId, qty: item.qty, title: item.title }]
        : [],
    ),
    products: other.flatMap(({ item, code }) =>
      code && code !== DEPOSIT_PRODUCT_CODE ? [{ code, qty: item.qty, title: item.title }] : [],
    ),
    otherItems: other.flatMap(({ item, code }) => (!code && !item.boxTypeId ? [item.title] : [])),
  };
}
