import { and, asc, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { clients, orders, orderSchedules } from "@/db/schema";
import { ForbiddenError } from "@/server/guards";
import { buildDraft } from "@/server/intake/draft";
import { loadDictionaries } from "@/server/intake/prompt";
import { addOrderItem } from "@/server/order-items";
import {
  applyToFollowing,
  changeScheduleDays,
  createSchedule,
  createSchedulesFromWeek,
  planFromLastWeek,
  deleteSchedule,
  listSchedules,
  runSchedules,
  setSchedulePaused,
} from "@/server/order-schedules";
import { transitionOrder } from "@/server/order-status";
import { updateOrder } from "@/server/orders";
import { changeDefaultPrice } from "@/server/prices";
import { isoWeekday, previousWeek, scheduleDates } from "@/utils/schedule";
import { makeClient, makeLocation } from "../db/helpers";
import { type OrderTestContext, setupOrderTests } from "./order-helpers";

/** Понеділок 14.12.2026, полудень за Києвом. */
const NOW = new Date("2026-12-14T10:00:00Z");
const MONDAY = "2026-12-14";
const MON_WED_FRI = { weekdays: [1, 3, 5] };
const DATES = [
  "2026-12-16",
  "2026-12-18",
  "2026-12-21",
  "2026-12-23",
  "2026-12-25",
  "2026-12-28",
  "2026-12-30",
  "2027-01-01",
  "2027-01-04",
  "2027-01-06",
  "2027-01-08",
  "2027-01-11",
  "2027-01-13",
];

describe("дати графіка", () => {
  it("з завтра на 31 день у вибрані дні, не пізніше «до»", () => {
    expect(isoWeekday(MONDAY)).toBe(1);
    expect(isoWeekday("2026-12-20")).toBe(7);
    expect(scheduleDates([1, 3, 5], MONDAY)).toEqual(DATES);
    expect(scheduleDates([1, 3, 5], MONDAY, "2026-12-21")).toEqual(DATES.slice(0, 3));
    expect(scheduleDates([], MONDAY)).toEqual([]);
  });

  it("минулий тиждень: з понеділка по неділю, хоч би який сьогодні день", () => {
    const week = { from: "2026-12-07", to: "2026-12-13" };
    expect(previousWeek(MONDAY)).toEqual(week);
    expect(previousWeek("2026-12-20")).toEqual(week);
  });
});

describe("графіки замовлень (D292)", () => {
  let t: OrderTestContext;
  let clientId: string;
  let counter = 0;

  beforeAll(async () => {
    t = await setupOrderTests();
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });
  beforeEach(async () => {
    // Кожен тест зі своїм клієнтом, щоб графіки не перетиналися.
    await t.db.update(orderSchedules).set({ deletedAt: new Date() });
    counter += 1;
    clientId = (await makeClient(t.db, { name: `Графік ${counter}` })).id;
  });

  const draft = (overrides: Parameters<OrderTestContext["create"]>[0] = {}) =>
    t.create({ clientId, orderDate: MONDAY, kgSold: 40, deliveryText: "Склад", ...overrides });

  const origin = async (overrides: Parameters<OrderTestContext["create"]>[0] = {}) => {
    const order = await draft(overrides);
    await transitionOrder(t.db, t.users.manager, order.id, "confirmed");
    return order;
  };

  const ofClient = () =>
    t.db
      .select()
      .from(orders)
      .where(and(eq(orders.clientId, clientId), isNull(orders.deletedAt)))
      .orderBy(asc(orders.orderDate), asc(orders.number));

  const scheduled = async () => (await ofClient()).filter((row) => row.scheduleDate !== null);

  const make = async (days: { weekdays: number[]; untilDate?: string } = MON_WED_FRI) => {
    const order = await origin();
    const result = await createSchedule(t.db, t.users.manager, order.id, days, NOW);
    return { order, ...result };
  };

  it("створює підтверджені замовлення на місяць наперед із даними замовлення", async () => {
    const { order, created, scheduleId } = await make();
    expect(created).toBe(DATES.length);
    const rows = await scheduled();
    expect(rows.map((row) => row.orderDate)).toEqual(DATES);
    for (const row of rows) {
      expect(row).toMatchObject({
        status: "confirmed",
        scheduleId,
        kgSold: "40.000",
        deliveryText: "Склад",
        paymentKind: "fop",
        pricePerKgSnapshot: "75.00",
      });
    }
    // Вихідне замовлення позначене графіком, але своєї дати в ньому не займає.
    const [source] = await t.db.select().from(orders).where(eq(orders.id, order.id));
    expect(source).toMatchObject({ scheduleId, scheduleDate: null });
  });

  describe("одночасні зміни (D423)", () => {
    type Client = OrderTestContext["ctx"]["client"];
    /**
     * PGlite має одне з'єднання, тож паралельну зміну відтворюємо так: щойно код просить замок на
     * рядок таблиці, перед ним виконується `change`, ніби інша транзакція саме завершилась.
     */
    const beforeLock = async (table: string, change: string, task: () => Promise<unknown>) => {
      const client = t.ctx.client;
      const original = client.transaction;
      let locks = 0;
      client.transaction = ((callback: Parameters<Client["transaction"]>[0]) =>
        original.call(client, (tx) => {
          const query = tx.query.bind(tx);
          tx.query = (async (text: string, ...rest: unknown[]) => {
            if (text.includes(`from "${table}"`) && text.includes("for update")) {
              locks += 1;
              if (locks === 1) await query(change);
            }
            return (query as (...args: unknown[]) => unknown)(text, ...rest);
          }) as typeof tx.query;
          return callback(tx);
        })) as Client["transaction"];
      try {
        return await task();
      } finally {
        client.transaction = original;
        expect(locks).toBeGreaterThan(0);
      }
    };

    it("повтор уже ввімкнули в іншому вікні: другого графіка немає", async () => {
      const { scheduleId } = await make();
      const second = await origin();
      const enable = `update orders set schedule_id = '${scheduleId}' where id = '${second.id}'`;
      await expect(
        beforeLock("orders", enable, () =>
          createSchedule(t.db, t.users.manager, second.id, MON_WED_FRI, NOW),
        ),
      ).rejects.toThrow("вже повторюється");
    });

    it("нічний прохід бачить паузу, поставлену, поки він чекав", async () => {
      const { scheduleId } = await make();
      const before = (await scheduled()).length;
      const later = new Date("2026-12-21T10:00:00Z");
      const pause = `update order_schedules set paused_at = now() where id = '${scheduleId}'`;
      const result = await beforeLock("order_schedules", pause, () => runSchedules(t.db, later));
      expect(result).toMatchObject({ created: 0, failed: 0 });
      expect(await scheduled()).toHaveLength(before);
    });
  });

  it("повторний прохід нічого не дублює, а через тиждень додає наступні", async () => {
    await make();
    expect(await runSchedules(t.db, NOW)).toMatchObject({ created: 0, failed: 0 });
    const later = new Date("2026-12-21T10:00:00Z");
    expect(await runSchedules(t.db, later)).toMatchObject({ created: 3, failed: 0 });
    expect((await scheduled()).at(-1)!.orderDate).toBe("2027-01-20");
  });

  it("скасоване й перенесене замовлення не створюються знову", async () => {
    await make();
    const [first, second] = await scheduled();
    await transitionOrder(t.db, t.users.owner, first!.id, "cancelled", { note: "не треба" });
    await updateOrder(t.db, t.users.manager, second!.id, { orderDate: "2026-12-19" });
    expect(await runSchedules(t.db, NOW)).toMatchObject({ created: 0 });
    expect(await scheduled()).toHaveLength(DATES.length);
  });

  it("замовлення, вже введене руками на ту саму дату, не дублюється", async () => {
    const manual = await draft({ orderDate: DATES[0]! });
    const { created } = await make();
    expect(created).toBe(DATES.length - 1);
    const onDate = (await ofClient()).filter((row) => row.orderDate === DATES[0]);
    expect(onDate.map((row) => row.id)).toEqual([manual.id]);
    expect(onDate[0]!.scheduleDate).toBe(DATES[0]);
  });

  it("копіює другий вид льоду, доставку й додаткові позиції", async () => {
    const order = await draft({
      extraIce: [{ iceTypeId: t.ice3, kgSold: 10, price: "90" }],
      deliveryMethod: "our_delivery",
      deliveryPrice: "200",
    });
    await t.db.transaction(async (tx) => {
      await addOrderItem(tx, t.users.manager, order.id, {
        kind: "other",
        title: "Рукавиці",
        qty: 2,
        price: 50,
      });
    });
    await transitionOrder(t.db, t.users.manager, order.id, "confirmed");
    await changeDefaultPrice(t.db, t.users.owner, {
      iceTypeId: t.ice3,
      pricePerKg: "80",
      validFrom: "2026-01-01",
    });
    await createSchedule(t.db, t.users.manager, order.id, { weekdays: [2] }, NOW);
    const [next] = await scheduled();
    const [source] = await t.db.select().from(orders).where(eq(orders.id, order.id));
    expect(next).toMatchObject({ kgSold: "50.000", deliveryMethod: "our_delivery" });
    // Лід 40×75 + 10×80 (з прайсу), доставка 200, позиція 2×50; ручна ціна 90 не переноситься.
    expect(next!.total).toBe("4100.00");
    expect(source!.kgSold).toBe("50.000");
  });

  it("інші дні: зайві майбутні замовлення прибираються, бракуючі з'являються", async () => {
    const { scheduleId } = await make();
    await changeScheduleDays(t.db, t.users.manager, scheduleId, { weekdays: [1, 2] }, NOW);
    const days = new Set((await scheduled()).map((row) => isoWeekday(row.orderDate)));
    expect([...days].sort()).toEqual([1, 2]);
    expect((await ofClient()).some((row) => row.orderDate === MONDAY)).toBe(true);
  });

  it("пауза прибирає майбутні (крім запакованих), відновлення створює знову", async () => {
    const { scheduleId, order } = await make();
    const [first] = await scheduled();
    await transitionOrder(t.db, t.users.owner, first!.id, "packed");
    await setSchedulePaused(t.db, t.users.manager, scheduleId, true, NOW);
    expect((await ofClient()).map((row) => row.id)).toEqual([order.id, first!.id]);
    expect(await runSchedules(t.db, NOW)).toMatchObject({ created: 0 });
    await setSchedulePaused(t.db, t.users.manager, scheduleId, false, NOW);
    expect(await scheduled()).toHaveLength(DATES.length);
  });

  it("«це й наступні» міняє це й пізніші, раніші лишає", async () => {
    await make();
    const rows = await scheduled();
    const third = rows[2]!;
    await updateOrder(t.db, t.users.manager, third.id, { kgSold: 60 });
    await applyToFollowing(t.db, t.users.manager, third.id, NOW);
    const after = await scheduled();
    expect(after.map((row) => row.orderDate)).toEqual(DATES);
    expect(after.map((row) => Number(row.kgSold))).toEqual([40, 40, ...Array(11).fill(60)]);
    expect(after[2]!.id).toBe(third.id);
  });

  it("видалення графіка прибирає майбутні замовлення; «Регулярні» показують лише діючі", async () => {
    const { scheduleId, order } = await make();
    const [item] = await listSchedules(t.db, t.users.manager, { now: NOW });
    expect(item).toMatchObject({
      id: scheduleId,
      weekdays: [1, 3, 5],
      kg: 40,
      iceTypeName: expect.any(String),
      place: "Склад",
      isPaused: false,
      nextDate: DATES[0],
    });
    await deleteSchedule(t.db, t.users.manager, scheduleId, NOW);
    expect((await ofClient()).map((row) => row.id)).toEqual([order.id]);
    expect(await listSchedules(t.db, t.users.manager)).toEqual([]);
  });

  it("заявка на день із замовленням за графіком: чернетка попереджає першим пунктом", async () => {
    await make();
    const [first] = await scheduled();
    const [card] = await t.db.select().from(clients).where(eq(clients.id, clientId));
    const dictionaries = await loadDictionaries(t.db);
    const draftFor = async (date: string, locationId = t.location) =>
      (
        await buildDraft(
          t.db,
          {
            client: { code: card!.code, name_guess: null, confidence: 0.9 },
            order_date: date,
            kg_sold: 45,
            kg_to_produce: null,
            price_per_kg: null,
            delivery_price: null,
            ice_type: null,
            box: { type_code: null, count: null, ownership: null },
            delivery: {
              method: "pickup",
              city: null,
              np_warehouse_number: null,
              address: null,
              time_window: null,
              recipient_name: null,
              recipient_phone: null,
            },
            payment_hint: null,
            comment: null,
            unclear: ["Щось інше"],
          },
          { locationId, messageDay: MONDAY, dictionaries },
        )
      ).unclear;

    const notes = await draftFor(DATES[0]!);
    expect(notes[0]).toBe(
      `За графіком на 16.12.2026 вже є замовлення № ${first!.number} (40 кг): якщо це коригування, змініть його, а цю чернетку відхиліть.`,
    );
    expect(notes).toContain("Щось інше");
    // Заявка того ж клієнта в іншій локації з графіком цієї не пов'язана (D371).
    const other = await makeLocation(t.db);
    expect((await draftFor(DATES[0]!, other.id)).join(" ")).not.toContain("За графіком");
    // День без графіка й скасоване замовлення не попереджають.
    expect((await draftFor("2026-12-17")).join(" ")).not.toContain("За графіком");
    await transitionOrder(t.db, t.users.owner, first!.id, "cancelled", { note: "не треба" });
    expect((await draftFor(DATES[0]!)).join(" ")).not.toContain("За графіком");
  });

  it("графік із минулого тижня: однакові замовлення разом зі своїми днями (D297)", async () => {
    // Пн і Ср однакові (коментар не рахується), Пт інша вага; чернетка не враховується.
    await origin({ orderDate: "2026-12-07", comment: "перший" });
    await origin({ orderDate: "2026-12-09", comment: "другий" });
    await origin({ orderDate: "2026-12-11", kgSold: 60 });
    await draft({ orderDate: "2026-12-10", kgSold: 10 });

    const plan = await planFromLastWeek(t.db, t.users.manager, clientId, NOW);
    expect(plan).toMatchObject({ from: "2026-12-07", to: "2026-12-13", hadOrders: true });
    expect(plan.groups.map((group) => [group.weekdays, group.kg])).toEqual([
      [[1, 3], 40],
      [[5], 60],
    ]);

    const ids = plan.groups.map((group) => group.orderId);
    const result = await createSchedulesFromWeek(t.db, t.users.manager, clientId, ids, NOW);
    expect(result.schedules).toBe(2);
    const upcoming = (await ofClient()).filter((row) => row.scheduleDate !== null);
    expect(upcoming).toHaveLength(result.created);
    expect(upcoming.every((row) => row.status === "confirmed")).toBe(true);
    expect(upcoming.map((row) => row.scheduleDate)).toEqual(
      expect.arrayContaining(["2026-12-16", "2026-12-18", "2026-12-21"]),
    );

    // Вдруге пропонувати нічого: і план порожній, і повторне натискання нічого не створює.
    const again = await planFromLastWeek(t.db, t.users.manager, clientId, NOW);
    expect(again).toMatchObject({ hadOrders: true, groups: [] });
    await expect(
      createSchedulesFromWeek(t.db, t.users.manager, clientId, ids, NOW),
    ).rejects.toThrow("Оберіть хоча б одне замовлення");
    await expect(planFromLastWeek(t.db, t.users.location_lead, clientId, NOW)).rejects.toThrow(
      ForbiddenError,
    );
  });

  it("чернетку, без способу оплати, двічі чи чужою роллю графік не створити", async () => {
    await expect(
      createSchedule(t.db, t.users.manager, (await draft()).id, MON_WED_FRI, NOW),
    ).rejects.toThrow("Спершу підтвердіть");
    const unknown = await origin();
    await t.db.update(orders).set({ paymentKind: "unknown" }).where(eq(orders.id, unknown.id));
    await expect(
      createSchedule(t.db, t.users.manager, unknown.id, MON_WED_FRI, NOW),
    ).rejects.toThrow("Вкажіть спосіб оплати");
    const { order } = await make();
    await expect(createSchedule(t.db, t.users.manager, order.id, MON_WED_FRI, NOW)).rejects.toThrow(
      "вже повторюється",
    );
    await expect(
      createSchedule(t.db, t.users.production, order.id, MON_WED_FRI, NOW),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      createSchedule(t.db, t.users.manager, (await origin()).id, { weekdays: [] }, NOW),
    ).rejects.toThrow("Оберіть хоча б один день тижня.");
  });
});
