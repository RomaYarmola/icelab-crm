import { and, eq, inArray, sql } from "drizzle-orm";
import { withActor } from "@/db/actor";
import { boxes, clients, orderItems, orderPriceChanges, orders } from "@/db/schema";
import type { OrderStatus } from "@/constants/constants";
import type { AnyPgDatabase } from "@/db/types";
import { parseDecimal } from "@/utils/orderMath";
import { resettleAfterTotalChange, settlePayment } from "./cash-settlement";
import { ValidationError } from "./errors";
import { draftWarehouse } from "./intake/draft-warehouse";
import { saveWarehouseAddress } from "./intake/np-warehouse";
import { ForbiddenError, type AppUser, requirePermission } from "./guards";
import { iceItemTitle, loadOrderIceLines } from "./order-ice";
import { checkTransition, isReadyToClose, STATUS_TIMESTAMP_COLUMN } from "./order-rules";
import { isUaPhone } from "./order-manual-rules";
import { loadOrderRow } from "./orders";
import { parsePricePerKg } from "./price-rules";
import { resolvePrice } from "./prices";

/**
 * Переходи статусів і зміна ціни підтвердженого замовлення (D51, D52). Кожен перехід іде в одній
 * транзакції з блокуванням замовлення: двоє не підтвердять його одночасно, ціна не зафіксується
 * двічі. Історію статусів (хто, коли, з якою приміткою) пише тригер бази.
 */

const STALE = "Статус замовлення вже змінився. Оновіть сторінку й повторіть.";

type TransitionOptions = {
  /** Причина скасування, причина кроку назад, примітка до ручного «Оплачено». */
  note?: string;
  /** Для скасування як дубля (D56): перше замовлення, дублем якого воно є. */
  duplicateOf?: string;
};

const NOTE_MESSAGES = {
  cancel: "Вкажіть причину скасування.",
  back: "Вкажіть, чому повертаєте замовлення на крок назад.",
  forward: "Вкажіть примітку: оплату до появи автоматичних платежів ставить власник вручну.",
} as const;

/**
 * Переводить замовлення в новий статус. Правила: `order-rules.ts` (хто, куди, чи потрібна
 * примітка); права за матрицею: «Запаковано» через `order_ready_status`, решта
 * через `orders`, обидва з урахуванням локації. Підтвердження фіксує ціну (D52). Повертає новий статус.
 */
export async function transitionOrder(
  db: AnyPgDatabase,
  actor: AppUser,
  orderId: string,
  to: OrderStatus,
  options: TransitionOptions = {},
): Promise<{ status: OrderStatus }> {
  const order = await loadOrderRow(db, orderId, actor);
  const check = checkTransition(order.status, to, actor.role, {
    wasShipped: order.shippedAt !== null,
  });
  if (!check.ok) {
    throw check.code === "forbidden"
      ? new ForbiddenError(check.reason)
      : new ValidationError(check.reason);
  }

  // «Запаковано» і «Повернути в роботу» (з «Запаковано») це кроки цеху (D73).
  const isProductionStep =
    (check.kind === "forward" && to === "packed") ||
    (check.kind === "back" && order.status === "packed");
  requirePermission(actor, isProductionStep ? "order_ready_status" : "orders", "write", {
    recordLocationId: order.locationId,
  });

  const note = options.note?.trim() ?? "";
  if (check.needsNote && check.kind !== "restore" && note === "")
    throw new ValidationError(NOTE_MESSAGES[check.kind]);

  let settledByCash = false as boolean;
  await withActor(
    db,
    actor.id,
    async (tx) => {
      const [current] = await tx.select().from(orders).where(eq(orders.id, order.id)).for("update");
      if (!current || current.deletedAt || current.status !== order.status) {
        throw new ValidationError(STALE);
      }
      const now = new Date();
      const set: Partial<typeof orders.$inferInsert> = { status: to };

      if (check.kind === "forward") {
        if (to === "confirmed") {
          // Чернетка із заявки без визначеного клієнта (B11, ТЗ 13): у виробництво не потрапляє.
          const [owner] = await tx
            .select({ isPlaceholder: clients.isPlaceholder })
            .from(clients)
            .where(eq(clients.id, current.clientId));
          if (owner?.isPlaceholder) {
            throw new ValidationError(
              "Оберіть справжнього клієнта замість «Новий клієнт», перш ніж підтвердити.",
            );
          }
          if ((current.draftPayload as { locationPending?: boolean } | null)?.locationPending) {
            throw new ValidationError(
              "Оберіть склад (Київ чи Львів) у формі чернетки й збережіть її, перш ніж підтвердити.",
            );
          }
          // Замовлення лише з боксами на продаж чи азотом (без льоду, D174, D176) підтверджується без типу льоду й кг.
          const [boxSale] = await tx
            .select({ id: orderItems.id })
            .from(orderItems)
            .where(
              and(
                eq(orderItems.orderId, current.id),
                inArray(orderItems.kind, ["box_sale", "other"]),
              ),
            )
            .limit(1);
          const boxesOnly =
            Boolean(boxSale) && !current.iceTypeId && !(parseDecimal(current.kgSold) > 0);
          if (!boxesOnly && !current.iceTypeId)
            throw new ValidationError("Вкажіть тип льоду, перш ніж підтвердити.");
          if (!boxesOnly && !(parseDecimal(current.kgSold) > 0)) {
            throw new ValidationError("Вкажіть, скільки кілограмів продано, перш ніж підтвердити.");
          }
          // Спосіб оплати обов'язковий (D258): чернетки з сайту й бота без нього не підтверджуються.
          if (current.paymentKind === "unknown") {
            throw new ValidationError(
              "Вкажіть спосіб оплати («Змінити замовлення»), перш ніж підтвердити.",
            );
          }
          // Чернетка Нової Пошти з бота чи сайту (№10, D260): без адреси й телефону +380 не підтверджується.
          if (current.deliveryMethod === "np" && current.draftPayload != null) {
            // Відділення, яке бот знайшов у довіднику, стає адресою клієнта лише тепер (D403).
            const warehouse = draftWarehouse(current);
            if (warehouse && isUaPhone(current.recipientPhone)) {
              set.addressId = await saveWarehouseAddress(tx, actor, current, warehouse);
              set.deliveryText = null;
            }
            if (!current.addressId && !warehouse) {
              throw new ValidationError(
                "Оберіть адресу Нової Пошти («Змінити замовлення»), перш ніж підтвердити.",
              );
            }
            if (!isUaPhone(current.recipientPhone)) {
              throw new ValidationError(
                "Вкажіть телефон отримувача у форматі +380XXXXXXXXX («Змінити замовлення»), перш ніж підтвердити.",
              );
            }
          }
          if (boxesOnly) {
            // Ціни боксів уже в позиціях; ціни за кг немає, у знімок йде нуль.
            set.pricePerKgSnapshot = "0.00";
            set.confirmedAt = now;
            set.confirmedBy = actor.id;
          } else if ((await loadOrderIceLines(tx, current)).length > 1) {
            // Кілька видів льоду (D269): ціну фіксуємо кожному, у знімок замовлення йде перший.
            const lines = await loadOrderIceLines(tx, current);
            for (const [index, line] of lines.entries()) {
              if (!line.iceTypeId || !(parseDecimal(line.kgSold) > 0)) {
                throw new ValidationError(
                  "Вкажіть вид і кілограми для кожного льоду, перш ніж підтвердити.",
                );
              }
              const price = line.priceManual
                ? line.price
                : (
                    await resolvePrice(tx, {
                      clientId: current.clientId,
                      iceTypeId: line.iceTypeId,
                      locationId: current.locationId,
                      date: current.orderDate,
                    })
                  )?.pricePerKg;
              if (!price || !(parseDecimal(price) > 0)) {
                throw new ValidationError(
                  `Немає ціни для льоду ${line.iceTypeName}: внесіть її в прайс чи в картку клієнта або вкажіть ціну в замовленні.`,
                );
              }
              if (index === 0) set.pricePerKgSnapshot = price;
              await tx.update(orderItems).set({ price }).where(eq(orderItems.id, line.itemId!));
            }
            set.confirmedAt = now;
            set.confirmedBy = actor.id;
          } else {
            const [iceItem] = await tx
              .select({ price: orderItems.price })
              .from(orderItems)
              .where(and(eq(orderItems.orderId, current.id), eq(orderItems.kind, "ice")))
              .limit(1);
            // Ціну, яку не вказали вручну, беремо за прайсом на дату виконання (D52).
            const resolved = current.priceManual
              ? null
              : await resolvePrice(tx, {
                  clientId: current.clientId,
                  // Тип льоду тут уже є: без нього й без боксів вище кинули б помилку.
                  iceTypeId: current.iceTypeId!,
                  locationId: current.locationId,
                  date: current.orderDate,
                });
            const price = current.priceManual ? (iceItem?.price ?? "0") : resolved?.pricePerKg;
            if (!price || !(parseDecimal(price) > 0)) {
              throw new ValidationError(
                "Немає ціни для цього типу льоду: внесіть її в прайс чи в картку клієнта або вкажіть ціну в замовленні.",
              );
            }
            set.pricePerKgSnapshot = price;
            set.confirmedAt = now;
            set.confirmedBy = actor.id;
            await tx
              .update(orderItems)
              .set({ price })
              .where(and(eq(orderItems.orderId, current.id), eq(orderItems.kind, "ice")));
          }
        } else if (to === "packed") {
          set.packedAt = now;
          set.producedAt = current.producedAt ?? now;
        } else if (to === "shipped") {
          set.shippedAt = now;
        } else if (to === "paid") {
          set.paidAt = now;
        } else if (to === "closed") {
          set.closedAt = now;
        }
      } else if (check.kind === "back") {
        // Залишаємо статус: знімаємо його мітку часу. Назад у чернетку розморожує й ціну (D52).
        const left = current.status as keyof typeof STATUS_TIMESTAMP_COLUMN;
        const column = STATUS_TIMESTAMP_COLUMN[left];
        if (column) set[column] = null;
        if (current.status === "packed") set.producedAt = null;
        if (current.status === "confirmed") {
          set.pricePerKgSnapshot = null;
          set.confirmedBy = null;
          // У чернетці замовлення могли змінити: після підтвердження для цеху воно знову «Нове».
          set.seenByProductionAt = null;
        }
      } else if (check.kind === "restore") {
        // Скасоване знову чернетка (D410): мітки кроків знімаємо, ціну розморожуємо, при
        // підтвердженні вона береться наново. Причина скасування лишається в історії статусів.
        for (const column of Object.values(STATUS_TIMESTAMP_COLUMN)) set[column] = null;
        set.producedAt = null;
        set.confirmedBy = null;
        set.pricePerKgSnapshot = null;
        set.cancelReason = null;
        set.duplicateOf = null;
        set.seenByProductionAt = null;
      } else {
        set.cancelReason = note;
        if (options.duplicateOf) set.duplicateOf = options.duplicateOf;
      }

      await tx.update(orders).set(set).where(eq(orders.id, current.id));

      // Готівку могли прийняти раніше, ніж замовлення відправили чи запакували (самовивіз):
      // тоді «Оплачено» ставимо одразу після цього кроку (ТЗ 5.1, D67).
      if (check.kind === "forward" && (to === "shipped" || to === "packed")) {
        const [updated] = await tx.select().from(orders).where(eq(orders.id, current.id));
        if (updated && (await settlePayment(tx, updated))) settledByCash = true;
      }
    },
    { note: note || undefined },
  );

  // Автозакриття лише після кроку вперед до «Оплачено»: коли власник повертає замовлення з «Закрито»
  // на «Оплачено» (щоб виправити касу, D69), воно не має одразу закритись знову.
  if ((check.kind === "forward" && to === "paid") || settledByCash) {
    await closeIfDone(db, order.id);
  }
  const [latest] = await db
    .select({ status: orders.status })
    .from(orders)
    .where(eq(orders.id, order.id));
  return { status: latest?.status ?? to };
}

/**
 * Автозакриття (D51): оплачене замовлення без боргу по боксах стає «Закрито». Викликається після
 * «Оплачено»; блоки B9 (повернення боксів) і B13 (оплати) викликатимуть її теж. Виконує система.
 * Повертає, чи замовлення закрито.
 */
export async function closeIfDone(
  db: AnyPgDatabase,
  orderId: string,
  boxDebts?: number,
): Promise<boolean> {
  return withActor(
    db,
    null,
    async (tx) => {
      const [current] = await tx.select().from(orders).where(eq(orders.id, orderId)).for("update");
      if (!current || current.deletedAt) return false;
      // Борг по боксах замовлення (D109): бокси, видані в цьому замовленні й ще «У клієнта».
      const debts =
        boxDebts ??
        (
          await tx
            .select({ n: sql<number>`count(*)::int` })
            .from(boxes)
            .where(and(eq(boxes.currentOrderId, current.id), eq(boxes.status, "at_client")))
        )[0]?.n ??
        0;
      if (!isReadyToClose(current, debts)) return false;
      await tx
        .update(orders)
        .set({ status: "closed", closedAt: new Date() })
        .where(eq(orders.id, current.id));
      return true;
    },
    { note: "Закрито автоматично: замовлення оплачене" },
  );
}

/**
 * Скасовує нове замовлення як дубль іншого (D56). Дубль має бути того самого клієнта. Скасування
 * іде за звичайними правилами (причина, права), у причині записано номер першого замовлення.
 */
export async function cancelAsDuplicate(
  db: AnyPgDatabase,
  actor: AppUser,
  orderId: string,
  originalId: string,
): Promise<void> {
  const order = await loadOrderRow(db, orderId, actor);
  const original = await loadOrderRow(db, originalId, actor);
  if (original.id === order.id)
    throw new ValidationError("Замовлення не може бути дублем самого себе.");
  if (original.clientId !== order.clientId) {
    throw new ValidationError("Дубль має бути замовленням того самого клієнта.");
  }
  if (original.status === "cancelled") {
    throw new ValidationError("Те замовлення скасоване: дублем воно бути не може.");
  }
  await transitionOrder(db, actor, order.id, "cancelled", {
    note: `Дубль замовлення №${original.number ?? "?"}`,
    duplicateOf: original.id,
  });
}

export type ChangePriceInput = {
  pricePerKg: string | number;
  note: string;
  /** Позиція «Лід», коли видів кілька (D269); без неї міняємо перший. */
  itemId?: string | null;
};

/**
 * Зміна ціни підтвердженого замовлення (D52): лише власник і лише з приміткою. Стара й нова ціна,
 * автор і причина лишаються окремим записом; позиція «Лід» і сума замовлення оновлюються.
 */
export async function changeOrderPrice(
  db: AnyPgDatabase,
  actor: AppUser,
  orderId: string,
  input: ChangePriceInput,
): Promise<void> {
  requirePermission(actor, "order_price_override", "write");
  const order = await loadOrderRow(db, orderId, actor);
  if (order.status === "draft") {
    throw new ValidationError("У чернетці ціну міняють у самому замовленні, примітка не потрібна.");
  }
  if (order.status === "closed" || order.status === "cancelled") {
    throw new ValidationError("У закритому чи скасованому замовленні ціну змінити не можна.");
  }
  const note = input.note.trim();
  if (note === "") throw new ValidationError("Вкажіть причину зміни ціни.");
  const newPrice = parsePricePerKg(input.pricePerKg);
  const snapshot = order.pricePerKgSnapshot;
  if (snapshot === null) throw new ValidationError("У замовлення ще немає зафіксованої ціни.");
  // Кілька видів льоду (D269): міняють ціну вибраного, без вибору першого.
  const lines = await loadOrderIceLines(db, order);
  const line = input.itemId ? lines.find((entry) => entry.itemId === input.itemId) : lines[0];
  if (!line) throw new ValidationError("Такого льоду в замовленні немає. Оновіть сторінку.");
  const several = lines.length > 1;
  const isFirst = line === lines[0];
  const oldPrice = several ? line.price : snapshot;
  if (parseDecimal(oldPrice) === parseDecimal(newPrice)) {
    throw new ValidationError("Нова ціна збігається з поточною.");
  }

  let settled = false as boolean;
  await withActor(
    db,
    actor.id,
    async (tx) => {
      const [current] = await tx
        .select({ status: orders.status, price: orders.pricePerKgSnapshot, total: orders.total })
        .from(orders)
        .where(eq(orders.id, order.id))
        .for("update");
      if (!current || current.status !== order.status || current.price !== snapshot) {
        throw new ValidationError("Замовлення вже змінили. Оновіть сторінку й повторіть.");
      }
      await tx.insert(orderPriceChanges).values({
        orderId: order.id,
        oldPrice,
        newPrice,
        note: several ? `${iceItemTitle(line.iceTypeName)}: ${note}` : note,
        changedBy: actor.id,
      });
      if (!several || isFirst) {
        await tx
          .update(orders)
          .set({ pricePerKgSnapshot: newPrice, priceManual: true })
          .where(eq(orders.id, order.id));
      }
      await tx
        .update(orderItems)
        .set(several ? { price: newPrice, priceManual: true } : { price: newPrice })
        .where(
          several
            ? eq(orderItems.id, line.itemId!)
            : and(eq(orderItems.orderId, order.id), eq(orderItems.kind, "ice")),
        );
      // Сума стала іншою: статус має відповідати вже отриманим грошам (D417).
      const [updated] = await tx.select().from(orders).where(eq(orders.id, order.id));
      settled =
        updated !== undefined &&
        (await resettleAfterTotalChange(tx, updated, current.total)) === "paid";
    },
    { note },
  );
  if (settled) await closeIfDone(db, order.id);
}

/** Статуси, з яких трекінг Нової Пошти сам ставить «Відправлено» (D389). */
export const AUTO_SHIP_STATUSES: readonly OrderStatus[] = ["confirmed", "in_production", "packed"];

/**
 * Автоматичне «Відправлено» за трекінгом Нової Пошти (B10, D129, ТЗ 5.4). Виконує система (без
 * користувача): посилка вже в Нової Пошти, тож у «Відправлено» переходить і «Підтверджено», якщо
 * цех не натиснув «Запаковано» (D389). Час пакування тоді лишається порожнім: його ніхто не
 * позначав. Чернетку, скасоване й пізніші статуси не чіпаємо. Як і при ручному кроці, готівку,
 * прийняту раніше, враховуємо одразу.
 * Повертає, чи статус змінився.
 */
export async function markShippedBySystem(
  db: AnyPgDatabase,
  orderId: string,
  note: string,
): Promise<boolean> {
  let changed = false;
  let settledByCash = false as boolean;
  await withActor(
    db,
    null,
    async (tx) => {
      const [current] = await tx.select().from(orders).where(eq(orders.id, orderId)).for("update");
      if (!current || current.deletedAt || !AUTO_SHIP_STATUSES.includes(current.status)) return;
      await tx
        .update(orders)
        .set({ status: "shipped", shippedAt: new Date() })
        .where(eq(orders.id, current.id));
      changed = true;
      const [updated] = await tx.select().from(orders).where(eq(orders.id, current.id));
      if (updated && (await settlePayment(tx, updated))) settledByCash = true;
    },
    { note },
  );
  if (settledByCash) await closeIfDone(db, orderId);
  return changed;
}
