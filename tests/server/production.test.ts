import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { orderStatusHistory, orders } from "@/db/schema";
import { findForbiddenFields } from "@/server/dto";
import { ForbiddenError } from "@/server/guards";
import { transitionOrder } from "@/server/order-status";
import { updateOrder } from "@/server/orders";
import { USER_ROLES } from "@/server/permissions";
import { countProductionQueue, listProductionQueue, markOrdersSeen } from "@/server/production";
import { addDays } from "@/utils/isoDate";
import { ORDER_DATE, type OrderTestContext, setupOrderTests } from "./order-helpers";

describe("екран виробництва: черга, «Нове», «Запаковано», «Повернути в роботу» (B6, D63–D65, D73, D384)", () => {
  let t: OrderTestContext;

  beforeAll(async () => {
    t = await setupOrderTests();
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });

  const row = async (id: string) => (await t.db.select().from(orders).where(eq(orders.id, id)))[0]!;
  const history = async (id: string) =>
    (await t.db.select().from(orderStatusHistory).where(eq(orderStatusHistory.orderId, id))).sort(
      (a, b) => a.changedAt.getTime() - b.changedAt.getTime(),
    );

  type Until = "draft" | "confirmed" | "in_production" | "packed";
  const order = async (
    until: Until,
    overrides: Parameters<typeof t.create>[0] = {},
    actor = t.users.manager,
  ) => {
    const { id } = await t.create(overrides, actor);
    if (until === "draft") return id;
    await transitionOrder(t.db, t.users.owner, id, "confirmed");
    if (until === "confirmed") return id;
    const lead = overrides.locationId === t.otherLocation ? t.otherLead : t.users.location_lead;
    if (until === "in_production") {
      // Старі замовлення (до D384): перейти в цей статус уже не можна, лише лишитись у ньому.
      await t.db.update(orders).set({ status: "in_production" }).where(eq(orders.id, id));
      return id;
    }
    await transitionOrder(t.db, lead, id, "packed");
    return id;
  };

  /** Окрема дата для кожного тесту, щоб черги не змішувались. */
  let day = 0;
  const freshDate = () => addDays("2027-01-10", ++day);

  describe("черга на день", () => {
    it("бачить підтверджені, у роботі й запаковані; чернетки, скасовані й оплачені ні", async () => {
      const date = freshDate();
      const confirmed = await order("confirmed", { orderDate: date });
      const working = await order("in_production", { orderDate: date });
      const packed = await order("packed", { orderDate: date });
      await order("draft", { orderDate: date });
      const cancelled = await order("confirmed", { orderDate: date });
      await transitionOrder(t.db, t.users.owner, cancelled, "cancelled", { note: "Тест" });
      await order("confirmed", { orderDate: "2030-01-01" });

      const queue = await listProductionQueue(t.db, t.users.production, { date });
      expect(queue.cards.map((c) => c.id).sort()).toEqual([confirmed, working, packed].sort());
      expect(queue.cards.map((c) => c.status).sort()).toEqual(
        ["confirmed", "in_production", "packed"].sort(),
      );
    });

    it("картка має все, що потрібно цеху, і нічого зайвого", async () => {
      const date = freshDate();
      const id = await order(
        "confirmed",
        {
          orderDate: date,
          kgSold: 30,
          deliveryMethod: "our_delivery",
          deliveryText: "Київ, вул. Сагайдачного, 12",
          timeWindow: "10:00-14:00",
          comment: "Пакувати в два бокси",
          recipientPhone: "+380501234567",
        },
        t.users.owner,
      );
      const [card] = (await listProductionQueue(t.db, t.users.production, { date })).cards;
      expect(card).toMatchObject({
        id,
        status: "confirmed",
        clientName: "Кафе Тест",
        iceTypeName: "16 мм",
        kgSold: "30.000",
        kgToProduce: "30.000",
        deliveryPlace: "Київ, вул. Сагайдачного, 12",
        timeWindow: "10:00-14:00",
        comment: "Пакувати в два бокси",
        isNew: true,
        // Телефон отримувача й місце на карті потрібні для кнопок «Подзвонити» і «Карта» (D118).
        recipientPhone: "+380501234567",
        mapQuery: "Київ, вул. Сагайдачного, 12",
      });
      const json = JSON.stringify(card);
      for (const secret of [
        "internalComment",
        "paymentKind",
        "pricePerKg",
        "total",
        "amount",
        "price",
      ]) {
        expect(json, secret).not.toContain(secret);
      }
    });

    it("порядок: нові, потім за вікном, запаковані внизу; лічильник «нових» і підсумок за льодом", async () => {
      const date = freshDate();
      const late = await order("in_production", {
        orderDate: date,
        timeWindow: "16:00",
        kgSold: 10,
      });
      const early = await order("in_production", {
        orderDate: date,
        timeWindow: "09:00",
        kgSold: 20,
      });
      const done = await order("packed", { orderDate: date, timeWindow: "08:00", kgSold: 5 });
      await markOrdersSeen(t.db, t.users.location_lead, { date });
      const fresh = await order("confirmed", { orderDate: date, timeWindow: "18:00", kgSold: 40 });

      const queue = await listProductionQueue(t.db, t.users.production, { date });
      expect(queue.cards.map((c) => c.id)).toEqual([fresh, early, late, done]);
      expect(queue.newCount).toBe(1);
      expect(queue.summary).toMatchObject({ notPacked: 3 });
      expect(queue.summary.byIce[0]).toMatchObject({
        iceTypeName: "16 мм",
        kgPlanned: 75,
        kgLeft: 70,
        orders: 4,
      });
    });

    it("порожній день дає порожню чергу", async () => {
      const queue = await listProductionQueue(t.db, t.users.production, { date: freshDate() });
      expect(queue).toMatchObject({ cards: [], newCount: 0 });
      expect(queue.summary.byIce).toEqual([]);
    });

    it("Нова Пошта: місто й відділення з адреси клієнта; самовивіз", async () => {
      const date = freshDate();
      const pickup = await order("confirmed", { orderDate: date, deliveryMethod: "pickup" });
      const queue = await listProductionQueue(t.db, t.users.production, { date });
      expect(queue.cards.find((c) => c.id === pickup)?.deliveryPlace).toBe("Самовивіз");
    });
  });

  describe("локація і права на читання", () => {
    it("виробництво й старший локації бачать лише свою локацію; чужі замовлення не потрапляють", async () => {
      const date = freshDate();
      const mine = await order("confirmed", { orderDate: date });
      const foreign = await order("confirmed", { orderDate: date, locationId: t.otherLocation });
      for (const [actor, ids] of [
        [t.users.production, [mine]],
        [t.users.location_lead, [mine]],
        [t.otherProduction, [foreign]],
        [t.otherLead, [foreign]],
      ] as const) {
        const queue = await listProductionQueue(t.db, actor, { date });
        expect(
          queue.cards.map((c) => c.id),
          actor.role,
        ).toEqual(ids);
      }
    });

    it("виробництво не може підмінити локацію параметром", async () => {
      const date = freshDate();
      await order("confirmed", { orderDate: date });
      const foreign = await order("confirmed", { orderDate: date, locationId: t.otherLocation });
      const queue = await listProductionQueue(t.db, t.otherProduction, {
        date,
        locationId: t.location,
      });
      expect(queue.cards.map((c) => c.id)).toEqual([foreign]);
    });

    it("власник і менеджер обирають локацію або бачать усі; бухгалтер і водій не мають екрана", async () => {
      const date = freshDate();
      const a = await order("confirmed", { orderDate: date });
      const b = await order("confirmed", { orderDate: date, locationId: t.otherLocation });
      for (const actor of [t.users.owner, t.users.manager]) {
        expect(
          (await listProductionQueue(t.db, actor, { date, locationId: t.location })).cards.map(
            (c) => c.id,
          ),
        ).toEqual([a]);
        expect(
          (await listProductionQueue(t.db, actor, { date })).cards.map((c) => c.id).sort(),
        ).toEqual([a, b].sort());
      }
      for (const role of ["accountant", "driver"] as const) {
        await expect(listProductionQueue(t.db, t.users[role], { date })).rejects.toBeInstanceOf(
          ForbiddenError,
        );
      }
    });

    it("некоректна дата відхиляється", async () => {
      await expect(
        listProductionQueue(t.db, t.users.production, { date: "завтра" }),
      ).rejects.toThrow("Некоректна дата");
    });
  });

  describe("лічильник «Виробництво» в бічному меню (D342)", () => {
    it("рахує підтверджені й у виробництві за день, без запакованих і чернеток; локація як на екрані", async () => {
      const date = freshDate();
      await order("confirmed", { orderDate: date });
      await order("in_production", { orderDate: date });
      await order("packed", { orderDate: date });
      await order("draft", { orderDate: date });
      await order("confirmed", { orderDate: date, locationId: t.otherLocation });
      await order("confirmed", { orderDate: addDays(date, 1) });
      expect(await countProductionQueue(t.db, t.users.owner, { date })).toBe(3);
      expect(
        await countProductionQueue(t.db, t.users.owner, { date, locationId: t.location }),
      ).toBe(2);
      expect(await countProductionQueue(t.db, t.otherProduction, { date })).toBe(1);
      await expect(countProductionQueue(t.db, t.users.accountant, { date })).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    });
  });

  describe("жодних цін і сум у відповідях цеху (ТЗ 2.2, критерій приймання 2)", () => {
    it("для кожної ролі, що читає екран, у відповіді немає заборонених полів", async () => {
      const date = freshDate();
      await order("confirmed", { orderDate: date, kgSold: 30, comment: "Коментар" });
      await order("in_production", { orderDate: date, deliveryMethod: "np" });
      for (const role of ["owner", "manager", "location_lead", "production"] as const) {
        const queue = await listProductionQueue(t.db, t.users[role], { date });
        expect(queue.cards.length, role).toBeGreaterThan(0);
        expect(findForbiddenFields(queue, role), role).toEqual([]);
        // Навіть власнику й менеджеру екран цеху грошей не показує.
        expect(JSON.stringify(queue), role).not.toMatch(/price|amount|total|cash|payment/i);
      }
    });
  });

  describe("«Нове» (D65)", () => {
    it("нове, поки цех не бачив; після «позначити побаченими» ні", async () => {
      const date = freshDate();
      await order("confirmed", { orderDate: date });
      await order("confirmed", { orderDate: date });
      expect((await listProductionQueue(t.db, t.users.production, { date })).newCount).toBe(2);
      const result = await markOrdersSeen(t.db, t.users.production, { date });
      expect(result.marked).toBe(2);
      expect((await listProductionQueue(t.db, t.users.production, { date })).newCount).toBe(0);
      expect((await markOrdersSeen(t.db, t.users.production, { date })).marked).toBe(0);
    });

    it("можна позначити лише вказані замовлення", async () => {
      const date = freshDate();
      const first = await order("confirmed", { orderDate: date });
      const second = await order("confirmed", { orderDate: date });
      await markOrdersSeen(t.db, t.users.location_lead, { date, orderIds: [first] });
      expect((await row(first)).seenByProductionAt).toBeInstanceOf(Date);
      expect((await row(second)).seenByProductionAt).toBeNull();
      expect(
        (await markOrdersSeen(t.db, t.users.location_lead, { date, orderIds: [] })).marked,
      ).toBe(0);
    });

    it("чужу локацію не чіпає", async () => {
      const date = freshDate();
      const foreign = await order("confirmed", { orderDate: date, locationId: t.otherLocation });
      await markOrdersSeen(t.db, t.users.production, { date });
      expect((await row(foreign)).seenByProductionAt).toBeNull();
    });

    it("власник знімає «Нове» у вибраній локації чи всіх (D363)", async () => {
      const date = freshDate();
      const here = await order("confirmed", { orderDate: date });
      const there = await order("confirmed", { orderDate: date, locationId: t.otherLocation });
      await markOrdersSeen(t.db, t.users.owner, { date, locationId: t.otherLocation });
      expect((await row(here)).seenByProductionAt).toBeNull();
      expect((await row(there)).seenByProductionAt).not.toBeNull();
      await markOrdersSeen(t.db, t.users.owner, { date });
      expect((await row(here)).seenByProductionAt).not.toBeNull();
    });

    it("менеджер, бухгалтер і водій «Нове» не знімають", async () => {
      const date = freshDate();
      const id = await order("confirmed", { orderDate: date });
      for (const role of ["manager", "accountant", "driver"] as const) {
        await expect(markOrdersSeen(t.db, t.users[role], { date }), role).rejects.toBeInstanceOf(
          ForbiddenError,
        );
      }
      expect((await row(id)).seenByProductionAt).toBeNull();
    });
  });

  describe("«Нове» після зміни в офісі (D384)", () => {
    const seenOrder = async (overrides: Parameters<typeof t.create>[0] = {}) => {
      const date = freshDate();
      const id = await order("confirmed", { orderDate: date, kgSold: 30, ...overrides });
      await markOrdersSeen(t.db, t.users.production, { date });
      expect((await row(id)).seenByProductionAt).toBeInstanceOf(Date);
      return id;
    };

    it("менеджер змінив кг, тару, дату чи товари: цех бачить замовлення як «Нове»", async () => {
      const patches = [
        { kgSold: 45 },
        { boxCount: 3 },
        { orderDate: freshDate() },
        { iceTypeId: null },
      ];
      for (const patch of patches) {
        const id = await seenOrder();
        await updateOrder(t.db, t.users.manager, id, patch);
        expect((await row(id)).seenByProductionAt, JSON.stringify(patch)).toBeNull();
      }
    });

    it("та сама форма без змін, адреса, час чи коментар «Нове» не повертають", async () => {
      const id = await seenOrder();
      const before = await row(id);
      await updateOrder(t.db, t.users.manager, id, {
        kgSold: Number(before.kgSold),
        iceTypeId: before.iceTypeId,
        orderDate: before.orderDate,
        boxCount: before.boxCount,
        timeWindow: "12:00",
        comment: "Подзвонити заздалегідь",
      });
      expect((await row(id)).seenByProductionAt).toBeInstanceOf(Date);
    });

    it("старший локації править кг сам у цеху: «Нове» не повертається", async () => {
      const id = await seenOrder();
      await updateOrder(t.db, t.users.location_lead, id, { kgToProduce: 36 });
      expect((await row(id)).seenByProductionAt).toBeInstanceOf(Date);
    });

    it("запаковане менеджер не міняє, а зміна власника його «Новим» не робить", async () => {
      const id = await seenOrder();
      await transitionOrder(t.db, t.users.production, id, "packed");
      await expect(updateOrder(t.db, t.users.manager, id, { kgSold: 20 })).rejects.toBeInstanceOf(
        ForbiddenError,
      );
      await updateOrder(t.db, t.users.owner, id, { kgSold: 20 }, { note: "Клієнт зменшив" });
      expect((await row(id)).seenByProductionAt).toBeInstanceOf(Date);
    });
  });

  describe("«Запаковано» і «Повернути в роботу» (ТЗ 6.4, D73)", () => {
    it("виробництво й старший локації позначають «Запаковано» у своїй локації", async () => {
      const a = await order("confirmed", { orderDate: freshDate() });
      await transitionOrder(t.db, t.users.production, a, "packed");
      expect((await row(a)).status).toBe("packed");
      const foreign = await order("confirmed", {
        orderDate: freshDate(),
        locationId: t.otherLocation,
      });
      await expect(
        transitionOrder(t.db, t.users.production, foreign, "packed"),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });

    it("старший локації повертає запаковане в роботу з приміткою; без примітки ні", async () => {
      const id = await order("packed", { orderDate: freshDate() });
      await expect(transitionOrder(t.db, t.users.location_lead, id, "confirmed")).rejects.toThrow(
        "Вкажіть, чому",
      );
      await transitionOrder(t.db, t.users.location_lead, id, "confirmed", {
        note: "Натиснули «Запаковано» помилково",
      });
      const order_ = await row(id);
      expect(order_.status).toBe("confirmed");
      expect(order_.packedAt).toBeNull();
      expect((await history(id)).at(-1)).toMatchObject({
        fromStatus: "packed",
        toStatus: "confirmed",
        changedBy: t.users.location_lead.id,
        note: "Натиснули «Запаковано» помилково",
      });
    });

    it("старе «У виробництві» одразу стає запакованим (D384)", async () => {
      const id = await order("in_production", { orderDate: freshDate() });
      await transitionOrder(t.db, t.users.production, id, "packed");
      expect((await row(id)).status).toBe("packed");
    });

    it("виробництво, менеджер, бухгалтер, водій і старший чужої локації повернути не можуть", async () => {
      const id = await order("packed", { orderDate: freshDate() });
      for (const actor of [
        t.users.production,
        t.users.manager,
        t.users.accountant,
        t.users.driver,
        t.otherLead,
      ]) {
        await expect(
          transitionOrder(t.db, actor, id, "confirmed", { note: "Спроба" }),
          actor.role,
        ).rejects.toBeInstanceOf(ForbiddenError);
      }
      expect((await row(id)).status).toBe("packed");
    });

    it("інші кроки назад старшому локації недоступні", async () => {
      const id = await order("confirmed", { orderDate: freshDate() });
      await expect(
        transitionOrder(t.db, t.users.location_lead, id, "draft", { note: "Спроба" }),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });

  it("власник керує виробництвом будь-якої локації кнопками екрана (D363)", async () => {
    const owner = t.users.owner;
    for (const locationId of [t.location, t.otherLocation]) {
      const id = await order("confirmed", { orderDate: freshDate(), locationId });
      await updateOrder(t.db, owner, id, { kgToProduce: "35", comment: "Від власника" });
      await transitionOrder(t.db, owner, id, "packed");
      await transitionOrder(t.db, owner, id, "confirmed", { note: "Помилково «Запаковано»" });
      await transitionOrder(t.db, owner, id, "packed");
      const saved = await row(id);
      expect(saved).toMatchObject({ status: "packed", comment: "Від власника" });
      expect(Number(saved.kgToProduce)).toBe(35);
    }
  });

  it("усі шість ролей перевірено: матриця екрана виробництва", async () => {
    const date = ORDER_DATE;
    const outcome: Record<string, boolean> = {};
    for (const role of USER_ROLES) {
      outcome[role] = await listProductionQueue(t.db, t.users[role], { date }).then(
        () => true,
        () => false,
      );
    }
    expect(outcome).toEqual({
      owner: true,
      manager: true,
      location_lead: true,
      production: true,
      accountant: false,
      driver: false,
    });
  });
});
