import {
  and,
  asc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  notExists,
  notInArray,
} from "drizzle-orm";
import { z } from "zod";
import { withActor } from "@/db/actor";
import {
  cashEntries,
  clients,
  iceTypes,
  locations,
  orderItems,
  orders,
  orderSchedules,
  paymentMatches,
  products,
  profiles,
  shipments,
} from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { isIsoDate, todayIso } from "@/utils/isoDate";
import { isoWeekday, previousWeek, scheduleDates } from "@/utils/schedule";
import { reportError } from "./error-log";
import { parseInput, ValidationError } from "./errors";
import { type AppUser, requirePermission, requireRole } from "./guards";
import { DEPOSIT_PRODUCT_CODE } from "./order-box-deposit";
import { loadOrderBoxLines } from "./order-boxes";
import { loadOrderIceLines } from "./order-ice";
import { loadRentTerms, restoreRentTerms } from "./order-rent-copy";
import { transitionOrder } from "./order-status";
import { type CreateOrderInput, createOrder, loadOrderRow } from "./orders";

/**
 * Графіки повторюваних замовлень (D292). Графік тримає «зліпок» замовлення без дати й дні тижня;
 * CRM створює за ним підтверджені замовлення на місяць наперед. Разову зміну роблять у самому
 * замовленні; скасоване чи видалене замовлення графік не створює знову (дата вже зайнята).
 */

export type ScheduleTemplate = Omit<CreateOrderInput, "orderDate">;

type OrderRow = typeof orders.$inferSelect;
type ScheduleRow = typeof orderSchedules.$inferSelect;

/**
 * Зліпок графіка з його чинним клієнтом і локацією. Їх тримають колонки графіка: об'єднання
 * клієнтів (D46) міняє колонку, а в самому зліпку лишається прихований дубль.
 */
const templateOf = (
  schedule: Pick<ScheduleRow, "template" | "clientId" | "locationId">,
): ScheduleTemplate => ({
  ...(schedule.template as ScheduleTemplate),
  clientId: schedule.clientId,
  locationId: schedule.locationId,
});

const uuid = z.uuid("Некоректний ідентифікатор.");

const daysSchema = z
  .array(z.number().int().min(1).max(7))
  .min(1, "Оберіть хоча б один день тижня.")
  .max(7);

export type ScheduleDaysInput = { weekdays: number[]; untilDate?: string | null };

function parseDays(input: ScheduleDaysInput, today: string) {
  const weekdays = [...new Set(parseInput(daysSchema, input.weekdays))].sort();
  const untilDate = input.untilDate || null;
  if (untilDate && (!isIsoDate(untilDate) || untilDate < today)) {
    throw new ValidationError("Дата «до» не може бути в минулому.");
  }
  return { weekdays, untilDate };
}

function requireScheduleAuthor(actor: AppUser): void {
  requirePermission(actor, "orders", "write", { anyLocation: true });
  requireRole(actor, "owner", "manager");
}

/** Що графік копіює з замовлення. Ціни льоду, боксів і товарів беруться з прайсу на кожну дату. */
export async function templateFromOrder(
  db: AnyPgDatabase,
  order: OrderRow,
): Promise<ScheduleTemplate> {
  const [mainIce, ...moreIce] = await loadOrderIceLines(db, order);
  const boxes = await loadOrderBoxLines(db, order.id);
  const items = await db
    .select({ item: orderItems, code: products.code })
    .from(orderItems)
    .leftJoin(products, eq(products.id, orderItems.productId))
    .where(eq(orderItems.orderId, order.id))
    .orderBy(asc(orderItems.createdAt));

  const boxSales = items.flatMap(({ item }) =>
    item.kind === "box_sale" && item.boxTypeId
      ? [{ boxTypeId: item.boxTypeId, qty: Number(item.qty) }]
      : [],
  );
  const goods = items.flatMap(({ item, code }) =>
    item.kind === "other" && code && code !== DEPOSIT_PRODUCT_CODE ? [{ code, qty: item.qty }] : [],
  );
  const extras = items.flatMap(({ item, code }) =>
    item.kind === "other" && !code && !item.boxTypeId
      ? [
          {
            kind: "other" as const,
            title: item.title,
            qty: Number(item.qty),
            unit: item.unit,
            price: item.price,
          },
        ]
      : [],
  );
  const delivery = items.find(({ item }) => item.kind === "delivery")?.item;

  return {
    clientId: order.clientId,
    locationId: order.locationId,
    iceTypeId: order.iceTypeId,
    kgSold: mainIce!.kgSold,
    ...(moreIce.length > 0
      ? {
          extraIce: moreIce.map((line) => ({ iceTypeId: line.iceTypeId!, kgSold: line.kgSold })),
        }
      : {}),
    sourceId: order.sourceId,
    deliveryMethod: order.deliveryMethod,
    ...(order.npDeliveryKind ? { npDeliveryKind: order.npDeliveryKind } : {}),
    ...(order.deliveryMethod === "np" ? { npPayer: order.npPayer } : {}),
    addressId: order.addressId,
    deliveryText: order.deliveryText,
    timeWindow: order.timeWindow,
    recipientName: order.recipientName,
    recipientPhone: order.recipientPhone,
    ...(boxes.length > 0 ? { boxes } : { boxTypeId: order.boxTypeId, boxCount: order.boxCount }),
    boxOwnership: order.boxOwnership,
    ...(await loadRentTerms(db, order, boxes)),
    ...(boxSales.length > 0 ? { boxSales } : {}),
    ...(goods.length > 0 ? { products: goods } : {}),
    ...(extras.length > 0 ? { items: extras } : {}),
    ...(delivery ? { deliveryPrice: delivery.price } : {}),
    paymentKind: order.paymentKind,
    comment: order.comment,
  };
}

/**
 * Замовлення на цю дату, яке вже ввели руками (той самий клієнт, доставка, адреса й кілограми):
 * графік забирає його собі замість того, щоб створити друге.
 */
async function findSame(db: AnyPgDatabase, template: ScheduleTemplate, date: string) {
  const rows = await db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.clientId, template.clientId),
        eq(orders.orderDate, date),
        isNull(orders.scheduleId),
        isNull(orders.deletedAt),
        ne(orders.status, "cancelled"),
      ),
    );
  const total =
    Number(template.kgSold ?? 0) +
    (template.extraIce ?? []).reduce((sum, line) => sum + Number(line.kgSold), 0);
  return rows.find(
    (row) =>
      row.locationId === template.locationId &&
      row.iceTypeId === (template.iceTypeId ?? null) &&
      row.deliveryMethod === template.deliveryMethod &&
      row.addressId === (template.addressId ?? null) &&
      (row.deliveryText ?? "") === (template.deliveryText ?? "") &&
      (row.recipientPhone ?? "") === (template.recipientPhone ?? "") &&
      Number(row.kgSold) === total,
  );
}

/** Створює бракуючі замовлення графіка на місяць наперед. Повертає, скільки створено. */
async function generate(
  db: AnyPgDatabase,
  actor: AppUser,
  schedule: ScheduleRow,
  today: string,
): Promise<number> {
  if (schedule.pausedAt || schedule.deletedAt) return 0;
  const taken = new Set(
    (
      await db
        .select({ date: orders.scheduleDate })
        .from(orders)
        .where(and(eq(orders.scheduleId, schedule.id), isNotNull(orders.scheduleDate)))
    ).map((row) => row.date),
  );
  let created = 0;
  for (const date of scheduleDates(schedule.weekdays, today, schedule.untilDate)) {
    if (taken.has(date)) continue;
    await withActor(db, actor.id, async (tx) => {
      // Замок на графік: нічний прохід і зміна з екрана не створять одну дату двічі (D423). Поки
      // чекали замка, графік могли змінити чи поставити на паузу, тож дивимось на нього наново.
      const [current] = await tx
        .select()
        .from(orderSchedules)
        .where(eq(orderSchedules.id, schedule.id))
        .for("update");
      if (!current || current.pausedAt || current.deletedAt) return;
      if (!scheduleDates(current.weekdays, today, current.untilDate).includes(date)) return;
      const [existing] = await tx
        .select({ id: orders.id })
        .from(orders)
        .where(and(eq(orders.scheduleId, schedule.id), eq(orders.scheduleDate, date)));
      if (existing) return;
      const template = await restoreRentTerms(tx, templateOf(current));
      const same = await findSame(tx, template, date);
      const link = { scheduleId: schedule.id, scheduleDate: date };
      if (same) {
        await tx.update(orders).set(link).where(eq(orders.id, same.id));
        return;
      }
      const { id } = await createOrder(tx, actor, { ...template, orderDate: date });
      await tx.update(orders).set(link).where(eq(orders.id, id));
      await transitionOrder(tx, actor, id, "confirmed");
      created += 1;
    });
  }
  return created;
}

/**
 * Прибирає (м'яко) майбутні замовлення графіка, з якими ще нічого не робили: не запаковані, без
 * оплати й накладної. Дата графіка звільняється, тож їх можна створити наново. Замовлення, з якого
 * зроблено графік, без дати графіка (ввели руками) не чіпається.
 */
async function removeUpcoming(
  db: AnyPgDatabase,
  scheduleId: string,
  todayOrLater: string,
  {
    after = todayOrLater,
    keep = () => false,
  }: { after?: string; keep?: (date: string) => boolean } = {},
): Promise<number> {
  const rows = await db
    .select({ id: orders.id, date: orders.scheduleDate })
    .from(orders)
    .where(
      and(
        eq(orders.scheduleId, scheduleId),
        // Дата графіка, а не дата виконання: перенесене разово замовлення лишається «своїм» днем.
        gt(orders.scheduleDate, after),
        gt(orders.orderDate, todayOrLater),
        isNull(orders.deletedAt),
        inArray(orders.status, ["draft", "confirmed"]),
        notExists(
          db
            .select({ id: paymentMatches.id })
            .from(paymentMatches)
            .where(eq(paymentMatches.orderId, orders.id)),
        ),
        notExists(
          db.select({ id: shipments.id }).from(shipments).where(eq(shipments.orderId, orders.id)),
        ),
        notExists(
          db
            .select({ id: cashEntries.id })
            .from(cashEntries)
            .where(eq(cashEntries.orderId, orders.id)),
        ),
      ),
    );
  const ids = rows.filter((row) => !keep(row.date!)).map((row) => row.id);
  if (ids.length === 0) return 0;
  await db
    .update(orders)
    .set({ deletedAt: new Date(), scheduleDate: null })
    .where(inArray(orders.id, ids));
  return ids.length;
}

/** Графік для зміни: рядок блокується до кінця транзакції, тож дві зміни йдуть по черзі (D423). */
async function loadSchedule(db: AnyPgDatabase, scheduleId: string): Promise<ScheduleRow> {
  const [row] = await db
    .select()
    .from(orderSchedules)
    .where(
      and(eq(orderSchedules.id, parseInput(uuid, scheduleId)), isNull(orderSchedules.deletedAt)),
    )
    .for("update");
  if (!row) throw new ValidationError("Графік не знайдено.");
  return row;
}

/** Повторюється лише підтверджене замовлення: тоді всі дані вже перевірені. */
function assertRepeatable(order: OrderRow): void {
  if (order.status === "cancelled") {
    throw new ValidationError("Скасоване замовлення не повторюється.");
  }
  if (order.status === "draft") {
    throw new ValidationError(
      "Спершу підтвердіть замовлення: за графіком створюються одразу підтверджені.",
    );
  }
  if (order.paymentKind === "unknown") {
    throw new ValidationError("Вкажіть спосіб оплати, перш ніж вмикати повтор.");
  }
}

/** «Повторювати щотижня» на замовленні: графік і замовлення на місяць наперед. */
export async function createSchedule(
  db: AnyPgDatabase,
  actor: AppUser,
  orderId: string,
  input: ScheduleDaysInput,
  now: Date = new Date(),
): Promise<{ scheduleId: string; created: number }> {
  requireScheduleAuthor(actor);
  const today = todayIso(now);
  const days = parseDays(input, today);
  return withActor(db, actor.id, async (tx) => {
    // Замок до перевірки: повтор, увімкнений одночасно з двох вікон, не зробить двох графіків (D423).
    await tx
      .select({ id: orders.id })
      .from(orders)
      .where(eq(orders.id, parseInput(uuid, orderId)))
      .for("update");
    const order = await loadOrderRow(tx, orderId, actor);
    requirePermission(actor, "orders", "write", { recordLocationId: order.locationId });
    if (order.scheduleId) {
      const [current] = await tx
        .select({ deletedAt: orderSchedules.deletedAt })
        .from(orderSchedules)
        .where(eq(orderSchedules.id, order.scheduleId));
      if (current && !current.deletedAt) {
        throw new ValidationError("Це замовлення вже повторюється за графіком.");
      }
    }
    assertRepeatable(order);
    const [schedule] = await tx
      .insert(orderSchedules)
      .values({
        ...days,
        clientId: order.clientId,
        locationId: order.locationId,
        template: await templateFromOrder(tx, order),
        createdBy: actor.id,
      })
      .returning();
    // Саме замовлення теж «за графіком»; його дату не створюємо вдруге.
    const occupies = order.orderDate > today && days.weekdays.includes(isoWeekday(order.orderDate));
    await tx
      .update(orders)
      .set({ scheduleId: schedule!.id, scheduleDate: occupies ? order.orderDate : null })
      .where(eq(orders.id, order.id));
    const created = await generate(tx, actor, schedule!, today);
    return { scheduleId: schedule!.id, created };
  });
}

/** Інші дні чи кінцева дата: зайві майбутні замовлення прибираються, бракуючі створюються. */
export async function changeScheduleDays(
  db: AnyPgDatabase,
  actor: AppUser,
  scheduleId: string,
  input: ScheduleDaysInput,
  now: Date = new Date(),
): Promise<void> {
  requireScheduleAuthor(actor);
  const today = todayIso(now);
  const days = parseDays(input, today);
  await withActor(db, actor.id, async (tx) => {
    const schedule = await loadSchedule(tx, scheduleId);
    const [updated] = await tx
      .update(orderSchedules)
      .set(days)
      .where(eq(orderSchedules.id, schedule.id))
      .returning();
    await removeUpcoming(tx, schedule.id, today, {
      keep: (date) =>
        days.weekdays.includes(isoWeekday(date)) && (!days.untilDate || date <= days.untilDate),
    });
    await generate(tx, actor, updated!, today);
  });
}

/** Пауза (свята): майбутні замовлення прибираються; «відновити» створює їх знову. */
export async function setSchedulePaused(
  db: AnyPgDatabase,
  actor: AppUser,
  scheduleId: string,
  paused: boolean,
  now: Date = new Date(),
): Promise<void> {
  requireScheduleAuthor(actor);
  const today = todayIso(now);
  await withActor(db, actor.id, async (tx) => {
    const schedule = await loadSchedule(tx, scheduleId);
    const [updated] = await tx
      .update(orderSchedules)
      .set({ pausedAt: paused ? now : null })
      .where(eq(orderSchedules.id, schedule.id))
      .returning();
    if (paused) await removeUpcoming(tx, schedule.id, today);
    else await generate(tx, actor, updated!, today);
  });
}

export async function deleteSchedule(
  db: AnyPgDatabase,
  actor: AppUser,
  scheduleId: string,
  now: Date = new Date(),
): Promise<void> {
  requireScheduleAuthor(actor);
  await withActor(db, actor.id, async (tx) => {
    const schedule = await loadSchedule(tx, scheduleId);
    await removeUpcoming(tx, schedule.id, todayIso(now));
    await tx
      .update(orderSchedules)
      .set({ deletedAt: now })
      .where(eq(orderSchedules.id, schedule.id));
  });
}

/**
 * «Це й наступні»: графік переймає дані цього замовлення, а пізніші ще не розпочаті замовлення
 * створюються наново.
 */
export async function applyToFollowing(
  db: AnyPgDatabase,
  actor: AppUser,
  orderId: string,
  now: Date = new Date(),
): Promise<void> {
  requireScheduleAuthor(actor);
  const today = todayIso(now);
  await withActor(db, actor.id, async (tx) => {
    const order = await loadOrderRow(tx, orderId, actor);
    requirePermission(actor, "orders", "write", { recordLocationId: order.locationId });
    if (!order.scheduleId) throw new ValidationError("Це замовлення не за графіком.");
    const schedule = await loadSchedule(tx, order.scheduleId);
    assertRepeatable(order);
    const [updated] = await tx
      .update(orderSchedules)
      .set({
        clientId: order.clientId,
        locationId: order.locationId,
        template: await templateFromOrder(tx, order),
      })
      .where(eq(orderSchedules.id, schedule.id))
      .returning();
    const own = order.scheduleDate ?? order.orderDate;
    await removeUpcoming(tx, schedule.id, today, { after: own > today ? own : today });
    await generate(tx, actor, updated!, today);
  });
}

/** Графік замовлення для картки й форми; `null`, якщо замовлення не повторюється. */
export async function getSchedule(
  db: AnyPgDatabase,
  actor: AppUser,
  scheduleId: string | null,
): Promise<ScheduleSummary | null> {
  requirePermission(actor, "orders", "read", { anyLocation: true });
  if (!scheduleId) return null;
  const [row] = await db
    .select()
    .from(orderSchedules)
    .where(and(eq(orderSchedules.id, scheduleId), isNull(orderSchedules.deletedAt)));
  return row
    ? {
        id: row.id,
        weekdays: row.weekdays,
        untilDate: row.untilDate,
        isPaused: row.pausedAt !== null,
      }
    : null;
}

export type ScheduleSummary = {
  id: string;
  weekdays: number[];
  untilDate: string | null;
  isPaused: boolean;
};

export type ScheduleListItem = ScheduleSummary & {
  clientId: string;
  clientCode: string;
  clientName: string;
  locationName: string;
  kg: number;
  iceTypeName: string | null;
  deliveryMethod: NonNullable<CreateOrderInput["deliveryMethod"]>;
  /** Куди: отримувач і адреса з замовлення, за яким зроблено графік. */
  place: string;
  /** Найближче замовлення графіка: його дата й посилання на картку. */
  nextDate: string | null;
  nextOrderId: string | null;
};

/** Екран «Регулярні»: усі графіки за клієнтами. */
export async function listSchedules(
  db: AnyPgDatabase,
  actor: AppUser,
  { locationId, now = new Date() }: { locationId?: string; now?: Date } = {},
): Promise<ScheduleListItem[]> {
  requireScheduleAuthor(actor);
  const rows = await db
    .select({
      schedule: orderSchedules,
      clientCode: clients.code,
      clientName: clients.name,
      locationName: locations.name,
    })
    .from(orderSchedules)
    .innerJoin(clients, eq(clients.id, orderSchedules.clientId))
    .innerJoin(locations, eq(locations.id, orderSchedules.locationId))
    .where(
      and(
        isNull(orderSchedules.deletedAt),
        locationId ? eq(orderSchedules.locationId, parseInput(uuid, locationId)) : undefined,
      ),
    )
    .orderBy(asc(clients.name), asc(orderSchedules.createdAt));
  if (rows.length === 0) return [];
  const types = await db.select({ id: iceTypes.id, name: iceTypes.name }).from(iceTypes);
  const upcoming = await db
    .select({ id: orders.id, scheduleId: orders.scheduleId, date: orders.orderDate })
    .from(orders)
    .where(
      and(
        inArray(
          orders.scheduleId,
          rows.map((row) => row.schedule.id),
        ),
        isNull(orders.deletedAt),
        ne(orders.status, "cancelled"),
        gt(orders.orderDate, todayIso(now)),
      ),
    )
    .orderBy(asc(orders.orderDate));

  return rows.map(({ schedule, ...names }) => {
    const template = templateOf(schedule);
    const kg =
      Number(template.kgSold ?? 0) +
      (template.extraIce ?? []).reduce((sum, line) => sum + Number(line.kgSold), 0);
    const next = upcoming.find((order) => order.scheduleId === schedule.id);
    return {
      ...names,
      id: schedule.id,
      clientId: schedule.clientId,
      weekdays: schedule.weekdays,
      untilDate: schedule.untilDate,
      isPaused: schedule.pausedAt !== null,
      kg,
      iceTypeName: types.find((type) => type.id === template.iceTypeId)?.name ?? null,
      deliveryMethod: template.deliveryMethod ?? "other",
      place: [template.recipientName, template.deliveryText].filter(Boolean).join(", "),
      nextDate: next?.date ?? null,
      nextOrderId: next?.id ?? null,
    };
  });
}

/** Від чийого імені працює нічний прохід: автор графіка, інакше найстаріший активний власник. */
async function scheduleActor(db: AnyPgDatabase, createdBy: string | null): Promise<AppUser | null> {
  const active = await db
    .select()
    .from(profiles)
    .where(and(eq(profiles.isActive, true), inArray(profiles.role, ["owner", "manager"])))
    .orderBy(asc(profiles.createdAt));
  const row =
    active.find((profile) => profile.id === createdBy) ??
    active.find((profile) => profile.role === "owner");
  return row
    ? {
        id: row.id,
        email: null,
        fullName: row.fullName,
        role: row.role,
        locationId: row.locationId,
        locationName: null,
      }
    : null;
}

/** Нічний прохід: кожному діючому графіку додає замовлення, яких бракує на місяць наперед. */
export async function runSchedules(
  db: AnyPgDatabase,
  now: Date = new Date(),
): Promise<{ schedules: number; created: number; failed: number }> {
  const today = todayIso(now);
  const active = await db
    .select()
    .from(orderSchedules)
    .where(and(isNull(orderSchedules.deletedAt), isNull(orderSchedules.pausedAt)));
  let created = 0;
  let failed = 0;
  for (const schedule of active) {
    try {
      const actor = await scheduleActor(db, schedule.createdBy);
      if (!actor) throw new Error("Немає активного власника для графіка.");
      created += await generate(db, actor, schedule, today);
    } catch (error) {
      // Один зламаний графік (видалений клієнт, прихований вид льоду) не зупиняє решту.
      failed += 1;
      await reportError({ source: "route", error, path: "/api/cron/schedules" });
    }
  }
  return { schedules: active.length, created, failed };
}

// ---------------------------------------------------------------------------------------------
// Графік із минулого тижня (D297)
// ---------------------------------------------------------------------------------------------

/** Однакові замовлення минулого тижня: з чого буде один графік. */
export type WeekPlanGroup = {
  /** Останнє замовлення групи: з нього графік бере дані. */
  orderId: string;
  /** Дні тижня, яких ще немає в жодному такому графіку клієнта. */
  weekdays: number[];
  kg: number;
  iceTypeName: string | null;
  deliveryMethod: NonNullable<CreateOrderInput["deliveryMethod"]>;
  timeWindow: string | null;
  place: string;
};

export type WeekPlan = {
  from: string;
  to: string;
  /** Чи були минулого тиждня замовлення, які можна повторювати. */
  hadOrders: boolean;
  groups: WeekPlanGroup[];
};

/** JSON із ключами за абеткою: база повертає зліпок графіка з іншим порядком ключів. */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([key, item]) => `${key}:${stable(item)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** Однакові замовлення: усе, крім коментаря й джерела (у заявках із Telegram вони щоразу свої). */
function sameOrderKey(template: ScheduleTemplate): string {
  // Невизначені поля `stable` пропускає.
  // Графіки до появи платника в зліпку створювали замовлення з типовим платником.
  const npPayer = template.deliveryMethod === "np" ? (template.npPayer ?? "Recipient") : undefined;
  return stable({ ...template, npPayer, comment: undefined, sourceId: undefined });
}

/** Що з минулого тижня клієнта можна зробити графіком. Нічого не записує. */
export async function planFromLastWeek(
  db: AnyPgDatabase,
  actor: AppUser,
  clientId: string,
  now: Date = new Date(),
): Promise<WeekPlan> {
  requireScheduleAuthor(actor);
  const client = parseInput(uuid, clientId);
  const { from, to } = previousWeek(todayIso(now));
  const rows = await db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.clientId, client),
        gte(orders.orderDate, from),
        lte(orders.orderDate, to),
        isNull(orders.deletedAt),
        notInArray(orders.status, ["draft", "cancelled"]),
        ne(orders.paymentKind, "unknown"),
      ),
    )
    .orderBy(asc(orders.orderDate), asc(orders.number));
  if (rows.length === 0) return { from, to, hadOrders: false, groups: [] };

  const schedules = await db
    .select()
    .from(orderSchedules)
    .where(and(eq(orderSchedules.clientId, client), isNull(orderSchedules.deletedAt)));
  const active = new Set(schedules.map((schedule) => schedule.id));
  const covered = new Map<string, Set<number>>();
  const today = todayIso(now);
  for (const schedule of schedules) {
    if (schedule.untilDate && schedule.untilDate < today) continue;
    const key = sameOrderKey(await restoreRentTerms(db, templateOf(schedule)));
    const days = covered.get(key) ?? new Set<number>();
    for (const day of schedule.weekdays) days.add(day);
    covered.set(key, days);
  }

  const found = new Map<string, { row: OrderRow; template: ScheduleTemplate; days: Set<number> }>();
  for (const row of rows) {
    // Замовлення чинного графіка вже повторюється.
    if (row.scheduleId && active.has(row.scheduleId)) continue;
    const template = await templateFromOrder(db, row);
    const key = sameOrderKey(template);
    const days = found.get(key)?.days ?? new Set<number>();
    days.add(isoWeekday(row.orderDate));
    found.set(key, { row, template, days });
  }

  const types = await db.select({ id: iceTypes.id, name: iceTypes.name }).from(iceTypes);
  const groups = [...found].flatMap(([key, { row, template, days }]) => {
    const weekdays = [...days].filter((day) => !covered.get(key)?.has(day)).sort();
    if (weekdays.length === 0) return [];
    const kg =
      Number(template.kgSold ?? 0) +
      (template.extraIce ?? []).reduce((sum, line) => sum + Number(line.kgSold), 0);
    return [
      {
        orderId: row.id,
        weekdays,
        kg,
        iceTypeName: types.find((type) => type.id === template.iceTypeId)?.name ?? null,
        deliveryMethod: template.deliveryMethod ?? "other",
        timeWindow: template.timeWindow ?? null,
        place: [template.recipientName, template.deliveryText].filter(Boolean).join(", "),
      },
    ];
  });
  groups.sort((a, b) => a.weekdays[0]! - b.weekdays[0]!);
  return { from, to, hadOrders: true, groups };
}

/** Графіки з вибраних груп минулого тижня: по одному на групу, з її днями. */
export async function createSchedulesFromWeek(
  db: AnyPgDatabase,
  actor: AppUser,
  clientId: string,
  orderIds: readonly string[],
  now: Date = new Date(),
): Promise<{ schedules: number; created: number }> {
  requireScheduleAuthor(actor);
  const client = parseInput(uuid, clientId);
  return withActor(db, actor.id, async (tx) => {
    // Замок на клієнта: подвійне натискання не зробить два однакові графіки.
    await tx.select({ id: clients.id }).from(clients).where(eq(clients.id, client)).for("update");
    const plan = await planFromLastWeek(tx, actor, client, now);
    const chosen = plan.groups.filter((group) => orderIds.includes(group.orderId));
    if (chosen.length === 0) {
      throw new ValidationError("Оберіть хоча б одне замовлення: можливо, повтор уже увімкнено.");
    }
    let created = 0;
    for (const group of chosen) {
      const result = await createSchedule(
        tx,
        actor,
        group.orderId,
        { weekdays: group.weekdays },
        now,
      );
      created += result.created;
    }
    return { schedules: chosen.length, created };
  });
}
