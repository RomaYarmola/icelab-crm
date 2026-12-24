import { and, asc, desc, eq, inArray, isNotNull, isNull, type SQL } from "drizzle-orm";
import { withActor } from "@/db/actor";
import { clientAddresses, clientContacts, clients, orders } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { todayIso } from "@/utils/isoDate";
import { parseDecimal } from "@/utils/orderMath";
import { loadCashSummary, settlePayment } from "./cash-settlement";
import { recordCashEntry, type RecordCashResult } from "./cash";
import { kopecksToUah } from "./cash-rules";
import { ValidationError } from "./errors";
import { ForbiddenError, type AppUser } from "./guards";
import { closeIfDone } from "./order-status";
import { canDeliverOrders } from "./permissions";
import { describeDeliveryPlace, describeMapQuery } from "./production-rules";

/**
 * Водій (B12, ТЗ 2.1, 6.13, 8.2, D179–D184; D241: водії це також виробництво й старший локації).
 * Через Telegram-бота: бачить доставки дня
 * своєї локації, відмічає «Доставив» і вносить готівку. Окремі функції, а не картка замовлення:
 * водій отримує лише потрібне (клієнт, куди, коли, кг, телефон, скільки взяти готівкою), без цін.
 */

/** Статуси доставки, які бачить водій: до «Доставив» і після нього (вони рахуються в підсумку дня). */
const DRIVER_STATUSES = [
  "confirmed",
  "in_production",
  "packed",
  "shipped",
  "paid",
  "closed",
] as const;

export type DriverOrder = {
  id: string;
  number: number | null;
  clientName: string;
  status: (typeof DRIVER_STATUSES)[number];
  place: string;
  mapQuery: string | null;
  timeWindow: string | null;
  kg: number;
  recipientName: string | null;
  /** Телефон отримувача, а якщо його немає, контакту клієнта (D395). */
  recipientPhone: string | null;
  /** Телефон узято з контактів клієнта, а не із замовлення. */
  isClientPhone: boolean;
  comment: string | null;
  /** Скільки взяти готівкою (гривні рядком); `null`, якщо оплата не готівкою чи вже все прийнято. */
  cashDue: string | null;
  /** Кнопка «Доставив» доступна лише для запакованого. */
  canDeliver: boolean;
  /** Уже доставлено: «Відправлено» чи пізніший статус. */
  isDelivered: boolean;
};

/** Локація водія; `null` для власника без локації (D360): він возить по всіх локаціях. */
function assertDriver(actor: AppUser): string | null {
  if (!canDeliverOrders(actor.role)) throw new ForbiddenError();
  if (!actor.locationId && actor.role !== "owner") throw new ForbiddenError();
  return actor.locationId;
}

/** Доставки дня для водія: його локація (власник без локації бачить усі), спосіб «Власна доставка», дата `date` (за замовчуванням сьогодні). */
export async function listDriverOrders(
  db: AnyPgDatabase,
  actor: AppUser,
  date: string = todayIso(),
): Promise<DriverOrder[]> {
  return selectDriverOrders(db, actor, eq(orders.orderDate, date));
}

/** Одна доставка для водія будь-якого дня; `null`, якщо її немає або вона чужої локації. */
export async function getDriverOrder(
  db: AnyPgDatabase,
  actor: AppUser,
  orderId: string,
): Promise<DriverOrder | null> {
  const [order] = await selectDriverOrders(db, actor, eq(orders.id, orderId));
  return order ?? null;
}

async function selectDriverOrders(
  db: AnyPgDatabase,
  actor: AppUser,
  condition: SQL,
): Promise<DriverOrder[]> {
  const locationId = assertDriver(actor);
  const rows = await db
    .select({
      order: orders,
      clientName: clients.name,
      city: clientAddresses.cityText,
      addressText: clientAddresses.addressText,
      warehouse: clientAddresses.npWarehouseNumber,
    })
    .from(orders)
    .innerJoin(clients, eq(clients.id, orders.clientId))
    .leftJoin(clientAddresses, eq(clientAddresses.id, orders.addressId))
    .where(
      and(
        locationId ? eq(orders.locationId, locationId) : undefined,
        condition,
        eq(orders.deliveryMethod, "our_delivery"),
        inArray(orders.status, [...DRIVER_STATUSES]),
        isNull(orders.deletedAt),
      ),
    )
    .orderBy(asc(orders.timeWindow), asc(orders.number));

  // Телефону отримувача немає: беремо контакт клієнта, спершу основний.
  const withoutPhone = rows.filter((row) => !row.order.recipientPhone);
  const contacts =
    withoutPhone.length === 0
      ? []
      : await db
          .select({
            clientId: clientContacts.clientId,
            name: clientContacts.name,
            phone: clientContacts.phone,
          })
          .from(clientContacts)
          .where(
            and(
              inArray(
                clientContacts.clientId,
                withoutPhone.map((row) => row.order.clientId!),
              ),
              isNotNull(clientContacts.phone),
            ),
          )
          .orderBy(desc(clientContacts.isPrimary), asc(clientContacts.createdAt));

  const result: DriverOrder[] = [];
  for (const row of rows) {
    const { order } = row;
    const address =
      row.city === null && row.addressText === null && row.warehouse === null
        ? null
        : { cityText: row.city, addressText: row.addressText, npWarehouseNumber: row.warehouse };
    const source = {
      deliveryMethod: order.deliveryMethod,
      deliveryText: order.deliveryText,
      address,
    };
    let cashDue: string | null = null;
    if (order.paymentKind === "cash") {
      const summary = await loadCashSummary(db, order);
      if (!summary.paid && summary.remaining > 0) cashDue = kopecksToUah(summary.remaining);
    }
    const contact = order.recipientPhone
      ? undefined
      : contacts.find((item) => item.clientId === order.clientId);
    result.push({
      id: order.id,
      number: order.number,
      clientName: row.clientName,
      status: order.status as DriverOrder["status"],
      place: describeDeliveryPlace(source),
      mapQuery: describeMapQuery(source),
      timeWindow: order.timeWindow,
      kg: parseDecimal(order.kgSold),
      recipientName: order.recipientName ?? contact?.name ?? null,
      recipientPhone: order.recipientPhone ?? contact?.phone ?? null,
      isClientPhone: contact !== undefined,
      comment: order.comment,
      cashDue,
      canDeliver: order.status === "packed",
      isDelivered: ["shipped", "paid", "closed"].includes(order.status),
    });
  }
  return result;
}

async function loadOwnDelivery(db: AnyPgDatabase, actor: AppUser, orderId: string) {
  const locationId = assertDriver(actor);
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId));
  if (!order || order.deletedAt) throw new ValidationError("Замовлення не знайдено.");
  if (locationId && order.locationId !== locationId) throw new ForbiddenError();
  if (order.deliveryMethod !== "our_delivery") {
    throw new ValidationError("Це не власна доставка.");
  }
  return order;
}

export type DeliveredResult = {
  /** Вже було відмічено раніше: нічого не змінювали. */
  already: boolean;
  /** Чи варто питати про готівку: оплата готівкою і ще не все прийнято. */
  askCash: boolean;
  /** Скільки очікується (гривні рядком), якщо питаємо про готівку. */
  cashDue: string | null;
};

/**
 * «Доставив»: «Запаковано» → «Відправлено» (D181). Повторне натискання нічого не змінює. Готівку,
 * прийняту раніше, враховуємо одразу, як і при ручному кроці.
 */
export async function driverMarkDelivered(
  db: AnyPgDatabase,
  actor: AppUser,
  orderId: string,
): Promise<DeliveredResult> {
  const order = await loadOwnDelivery(db, actor, orderId);
  let already = false;
  let settled = false as boolean;
  await withActor(
    db,
    actor.id,
    async (tx) => {
      const [current] = await tx.select().from(orders).where(eq(orders.id, order.id)).for("update");
      if (!current || current.deletedAt) throw new ValidationError("Замовлення не знайдено.");
      if (["shipped", "paid", "closed"].includes(current.status)) {
        already = true;
        return;
      }
      if (current.status !== "packed") {
        throw new ValidationError("Замовлення ще не запаковане: цех його готує.");
      }
      await tx
        .update(orders)
        .set({ status: "shipped", shippedAt: new Date() })
        .where(eq(orders.id, current.id));
      const [updated] = await tx.select().from(orders).where(eq(orders.id, current.id));
      if (updated && (await settlePayment(tx, updated))) settled = true;
    },
    { note: "Доставив (бот водія)" },
  );
  if (settled) await closeIfDone(db, order.id);

  const [latest] = await db.select().from(orders).where(eq(orders.id, order.id));
  let cashDue: string | null = null;
  if (latest && latest.paymentKind === "cash" && latest.status === "shipped") {
    const summary = await loadCashSummary(db, latest);
    if (summary.remaining > 0 && !summary.paid) cashDue = kopecksToUah(summary.remaining);
  }
  return { already, askCash: cashDue !== null, cashDue };
}

/** Сума з відповіді водія: «450», «450,50», «450 грн», «450₴». Усе інше відхиляє `recordCashEntry`. */
export function cleanCashText(text: string): string {
  return text
    .replace(/(грн\.?|гривень|гривні|₴|uah)/gi, "")
    .replace(/\s+/g, "")
    .trim();
}

/** Готівка від водія (D182): запис зі способом «бот водія». Помилки вводу повертаємо як `ValidationError`. */
export async function driverRecordCash(
  db: AnyPgDatabase,
  actor: AppUser,
  orderId: string,
  text: string,
): Promise<RecordCashResult> {
  const order = await loadOwnDelivery(db, actor, orderId);
  const amount = cleanCashText(text);
  if (amount === "") throw new ValidationError("Напишіть суму цифрами, наприклад 450 або 450,50.");
  return recordCashEntry(db, actor, {
    orderId: order.id,
    amount,
    receivedBy: actor.fullName,
    via: "driver_bot",
  });
}
