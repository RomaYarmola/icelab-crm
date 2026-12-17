import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  boxTypes,
  clientAddresses,
  clientOwnBoxes,
  clients,
  orderBoxes,
  orderItems,
  orderSources,
  orders,
} from "@/db/schema";
import { updateClient } from "@/server/clients";
import { findForbiddenFields } from "@/server/dto";
import { ValidationError } from "@/server/errors";
import { ForbiddenError } from "@/server/guards";
import { lastSourceIdOf } from "@/server/order-form";
import { transitionOrder } from "@/server/order-status";
import {
  createOrder,
  deleteDraftOrder,
  getOrder,
  listOrders,
  loadOrderRow,
  summarizeOrders,
  updateOrder,
} from "@/server/orders";
import { USER_ROLES } from "@/server/permissions";
import { changeDefaultPrice } from "@/server/prices";
import { makeClient } from "../db/helpers";
import { ORDER_DATE, type OrderTestContext, setupOrderTests } from "./order-helpers";

describe("замовлення: створення, зміна, список, картка", () => {
  let t: OrderTestContext;

  beforeAll(async () => {
    t = await setupOrderTests();
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });

  const itemsOf = (orderId: string) =>
    t.db.select().from(orderItems).where(eq(orderItems.orderId, orderId));
  const row = async (id: string) => (await t.db.select().from(orders).where(eq(orders.id, id)))[0]!;

  it("джерело за замовчуванням: з останнього замовлення з форми, не з бота чи сайту (D260)", async () => {
    const [first, second] = await t.db.select({ id: orderSources.id }).from(orderSources).limit(2);
    const allowed = [first!.id, second!.id];
    await t.create({ sourceId: first!.id });
    const incoming = await t.create({ sourceId: second!.id });
    await t.db.update(orders).set({ draftPayload: {} }).where(eq(orders.id, incoming.id));
    expect(await lastSourceIdOf(t.db, t.users.manager, allowed)).toBe(first!.id);
    expect(await lastSourceIdOf(t.db, t.users.manager, [second!.id])).toBeNull();
  });

  describe("створення чернетки (D52, D53, D55)", () => {
    it("чернетка з номером, позицією «Лід», ціною з прайсу й сумою", async () => {
      const { id, number } = await t.create();
      expect(number).toBeGreaterThan(0);
      const order = await row(id);
      expect(order).toMatchObject({
        status: "draft",
        priceManual: false,
        pricePerKgSnapshot: null,
        kgSold: "30.000",
        total: "2250.00",
      });
      const [item] = await itemsOf(id);
      expect(item).toMatchObject({
        kind: "ice",
        title: "Лід 16 мм",
        qty: "30.000",
        unit: "кг",
        price: "75.00",
      });
    });

    it("Нова Пошта: вид відправки (відділення чи кур'єр), для інших способів знімається", async () => {
      const np = await t.create({ deliveryMethod: "np" });
      expect((await row(np.id)).npDeliveryKind).toBe("warehouse");
      await updateOrder(t.db, t.users.manager, np.id, { npDeliveryKind: "courier" });
      expect((await row(np.id)).npDeliveryKind).toBe("courier");
      await updateOrder(t.db, t.users.manager, np.id, { deliveryMethod: "pickup" });
      expect((await row(np.id)).npDeliveryKind).toBeNull();
      await updateOrder(t.db, t.users.manager, np.id, { deliveryMethod: "np" });
      expect((await row(np.id)).npDeliveryKind).toBe("warehouse");
      expect(
        (await row((await t.create({ deliveryMethod: "pickup" })).id)).npDeliveryKind,
      ).toBeNull();
    });

    it("тара рядками: 2 × mini або mini + довгий, підсумок у замовленні, місткість сумується", async () => {
      const mini = (await t.db.select().from(boxTypes).where(eq(boxTypes.code, "mini_9")))[0]!;
      const long = (
        await t.db.select().from(boxTypes).where(eq(boxTypes.code, "ours_long_46"))
      )[0]!;
      const plus = await makeClient(t.db, { name: "Тара рядками", markupPercentOverride: "10.00" });
      // 2 × Міні 9 л: 14 кг + 10% = 15, але вміщається 2 × 7 = 14.
      const two = await t.create({
        clientId: plus.id,
        kgSold: 14,
        boxes: [{ boxTypeId: mini.id, count: 2 }],
      });
      expect(await row(two.id)).toMatchObject({
        boxCount: 2,
        boxTypeId: mini.id,
        kgToProduce: "14.000",
      });
      // 1 × mini + 1 × довгий: два рядки, разом 2 бокси, місткість 7 + 33 = 40.
      const mixed = await t.create({
        clientId: plus.id,
        kgSold: 30,
        boxes: [
          { boxTypeId: mini.id, count: 1 },
          { boxTypeId: long.id, count: 1 },
        ],
      });
      expect(await row(mixed.id)).toMatchObject({
        boxCount: 2,
        boxTypeId: mini.id,
        kgToProduce: "33.000",
      });
      const lines = await t.db.select().from(orderBoxes).where(eq(orderBoxes.orderId, mixed.id));
      expect(lines.map((l) => [l.boxTypeId, l.count]).sort()).toEqual(
        [
          [mini.id, 1],
          [long.id, 1],
        ].sort(),
      );
      // Зміна рядків у чернетці: лишається один довгий, підсумок і «виготовити» перераховуються.
      await updateOrder(t.db, t.users.manager, mixed.id, {
        boxes: [{ boxTypeId: long.id, count: 3 }],
      });
      expect(await row(mixed.id)).toMatchObject({
        boxCount: 3,
        boxTypeId: long.id,
        kgToProduce: "33.000",
      });
      // Однакові рядки зливаються, кількість має бути цілою й додатною.
      const merged = await t.create({
        clientId: plus.id,
        boxes: [
          { boxTypeId: mini.id, count: 1 },
          { boxTypeId: mini.id, count: 2 },
        ],
      });
      expect(await row(merged.id)).toMatchObject({ boxCount: 3 });
      await expect(t.create({ boxes: [{ boxTypeId: mini.id, count: 0 }] })).rejects.toThrow();
      await expect(t.create({ boxes: [{ count: 1 }] })).rejects.toThrow("Оберіть бокс");
      // Без тари рядків немає.
      await updateOrder(t.db, t.users.manager, merged.id, { boxes: [] });
      expect(await row(merged.id)).toMatchObject({ boxCount: 0, boxTypeId: null });
    });

    it("комбінація: 1 бокс клієнта і 1 наш; чия тара береться з рядків, наших боксів видають лише наших", async () => {
      const mini = (await t.db.select().from(boxTypes).where(eq(boxTypes.code, "mini_9")))[0]!;
      const combo = await makeClient(t.db, { name: "Комбінація тари" });
      const [grey] = await t.db
        .insert(clientOwnBoxes)
        .values({ clientId: combo.id, name: "Сірий", capacityKg: "20" })
        .returning();
      const mixed = await t.create({
        clientId: combo.id,
        boxes: [
          { clientOwnBoxId: grey!.id, count: 1 },
          { boxTypeId: mini.id, count: 1 },
        ],
      });
      expect(await row(mixed.id)).toMatchObject({ boxCount: 2, boxOwnership: "ours" });
      const { loadBoxLineViews, ourBoxesNeeded } = await import("@/server/order-boxes");
      const views = (await loadBoxLineViews(t.db, [mixed.id])).get(mixed.id)!;
      expect(views.map((v) => [v.name, v.isClient])).toEqual([
        ["Сірий", true],
        ["Міні 9 л", false],
      ]);
      expect(ourBoxesNeeded("ours", 2, views)).toBe(1);
      // Усі рядки клієнта дають «клієнта», тоді видавати нічого не треба.
      const onlyClient = await t.create({
        clientId: combo.id,
        boxes: [{ clientOwnBoxId: grey!.id, count: 2 }],
      });
      expect(await row(onlyClient.id)).toMatchObject({ boxCount: 2, boxOwnership: "client" });
      const clientViews = (await loadBoxLineViews(t.db, [onlyClient.id])).get(onlyClient.id)!;
      expect(ourBoxesNeeded("client", 2, clientViews)).toBe(0);
      // Зміна рядків перераховує і чию тару.
      await updateOrder(t.db, t.users.manager, onlyClient.id, {
        boxes: [{ boxTypeId: mini.id, count: 1 }],
      });
      expect(await row(onlyClient.id)).toMatchObject({ boxCount: 1, boxOwnership: "ours" });
    });

    it("Нова Пошта: вид відправки, отримувач і телефон беруться зі збереженої адреси", async () => {
      const lviv = await makeClient(t.db, { name: "Адреса НП" });
      const [wh] = await t.db
        .insert(clientAddresses)
        .values({
          clientId: lviv.id,
          kind: "np_warehouse",
          label: "Склад",
          cityText: "Львів",
          recipientName: "Іван Петренко",
          recipientPhone: "+380501234567",
        })
        .returning();
      const [door] = await t.db
        .insert(clientAddresses)
        .values({
          clientId: lviv.id,
          kind: "np_address",
          label: "Кур'єр",
          cityText: "Львів",
          addressText: "вул. А, 1",
          recipientName: "Марія Коваль",
          recipientPhone: "+380671112233",
        })
        .returning();
      const order = await t.create({ clientId: lviv.id, deliveryMethod: "np", addressId: wh!.id });
      expect(await row(order.id)).toMatchObject({
        npDeliveryKind: "warehouse",
        recipientName: "Іван Петренко",
        recipientPhone: "+380501234567",
      });
      await updateOrder(t.db, t.users.manager, order.id, { addressId: door!.id });
      expect(await row(order.id)).toMatchObject({
        npDeliveryKind: "courier",
        recipientName: "Марія Коваль",
        recipientPhone: "+380671112233",
      });
    });

    it("власна адресна доставка: отримувач і телефон беруться зі збереженої адреси виду «доставка»", async () => {
      const own = await makeClient(t.db, { name: "Власна доставка" });
      const [addr] = await t.db
        .insert(clientAddresses)
        .values({
          clientId: own.id,
          kind: "delivery",
          label: "Офіс",
          cityText: "Київ",
          addressText: "вул. Хрещатик, 5",
          recipientName: "Олена Коваль",
          recipientPhone: "+380931112233",
        })
        .returning();
      const order = await t.create({
        clientId: own.id,
        deliveryMethod: "our_delivery",
        addressId: addr!.id,
      });
      expect(await row(order.id)).toMatchObject({
        deliveryMethod: "our_delivery",
        npDeliveryKind: null,
        recipientName: "Олена Коваль",
        recipientPhone: "+380931112233",
      });
    });

    it("кілограми лише цілі: дробове число відхиляється", async () => {
      await expect(t.create({ kgSold: 12.5 })).rejects.toThrow("цілими кілограмами");
      await expect(t.create({ kgSold: 30, kgToProduce: "30,5" })).rejects.toThrow(
        "цілими кілограмами",
      );
    });

    it("дробові кг клієнту з позначкою «Дробові кілограми», з точністю до 0,1 (D354)", async () => {
      const fractional = await makeClient(t.db, { name: "МЛ Діла тест", fractionalKg: true });
      const { id } = await t.create({ clientId: fractional.id, kgSold: "4,5" });
      expect(await row(id)).toMatchObject({ kgSold: "4.500", kgToProduce: "4.500" });
      await expect(t.create({ clientId: fractional.id, kgSold: 4.55 })).rejects.toThrow(
        "з точністю до 0,1",
      );
      // Зміна: дробове лише цьому клієнту; іншому клієнту те саме число не зберегти.
      await updateOrder(t.db, t.users.manager, id, { kgSold: "6,3" });
      expect(await row(id)).toMatchObject({ kgSold: "6.300", kgToProduce: "6.300" });
      await expect(
        updateOrder(t.db, t.users.manager, id, { clientId: t.client.id }),
      ).rejects.toThrow("цілими кілограмами");
      const whole = await t.create();
      await expect(updateOrder(t.db, t.users.manager, whole.id, { kgSold: "4,5" })).rejects.toThrow(
        "цілими кілограмами",
      );
    });

    it("«виготовити»: без надбавки в картці клієнта її немає ні для самовивозу, ні для Нової Пошти", async () => {
      for (const deliveryMethod of ["pickup", "np"] as const) {
        const order = await t.create({ deliveryMethod });
        expect(await row(order.id)).toMatchObject({
          kgToProduce: "30.000",
          markupPercentApplied: "0.00",
        });
      }
    });

    it("застосування «Важкий дим» надбавки не дає, лише окрема надбавка з картки клієнта", async () => {
      const smoke = await makeClient(t.db, {
        name: "Дим",
        applicationId: await t.applicationId("heavy_smoke"),
      });
      const a = await t.create({ clientId: smoke.id });
      expect((await row(a.id)).kgToProduce).toBe("30.000");
      const custom = await makeClient(t.db, { name: "Окрема", markupPercentOverride: "5.00" });
      const b = await t.create({ clientId: custom.id, deliveryMethod: "np" });
      expect(await row(b.id)).toMatchObject({
        kgToProduce: "31.000",
        markupPercentApplied: "5.00",
      });
    });

    it("надбавка не більша за місткість боксів (D165): 30 кг + 10% і два бокси по 16 кг дають 32", async () => {
      const own = await makeClient(t.db, {
        name: "Надбавка 10 ємність",
        markupPercentOverride: "10.00",
      });
      const small = (
        await t.db.select().from(boxTypes).where(eq(boxTypes.code, "ours_small_19"))
      )[0]!;
      expect(small.capacityKg).toBe("16.000");
      const capped = await t.create({ clientId: own.id, boxTypeId: small.id, boxCount: 2 });
      expect((await row(capped.id)).kgToProduce).toBe("32.000");
      // Без боксів обмеження немає, бокси ще не рахуються.
      const free = await t.create({ clientId: own.id });
      expect((await row(free.id)).kgToProduce).toBe("33.000");
      // Зміна кількості боксів у чернетці перераховує «виготовити».
      await updateOrder(t.db, t.users.manager, free.id, { boxTypeId: small.id, boxCount: 2 });
      expect((await row(free.id)).kgToProduce).toBe("32.000");
    });

    it("бокс клієнта (D164): його місткість обмежує, чужий бокс відхиляється, не клієнтська тара знімає вибір", async () => {
      const own = await makeClient(t.db, {
        name: "Клієнт з боксами",
        markupPercentOverride: "10.00",
      });
      const other = await makeClient(t.db, { name: "Інший з боксами" });
      const [grey] = await t.db
        .insert(clientOwnBoxes)
        .values({ clientId: own.id, name: "Сірий", capacityKg: "20" })
        .returning();
      const [foreign] = await t.db
        .insert(clientOwnBoxes)
        .values({ clientId: other.id, name: "Чужий" })
        .returning();
      await expect(
        t.create({
          clientId: own.id,
          boxOwnership: "client",
          clientOwnBoxId: foreign!.id,
          boxCount: 1,
        }),
      ).rejects.toThrow("не належить цьому клієнту");
      const made = await t.create({
        clientId: own.id,
        boxOwnership: "client",
        clientOwnBoxId: grey!.id,
        boxCount: 1,
      });
      // 30 кг + 10% = 33, але бокс вміщає 20; не менше проданого, тому 30.
      expect(await row(made.id)).toMatchObject({ clientOwnBoxId: grey!.id, kgToProduce: "30.000" });
      await updateOrder(t.db, t.users.manager, made.id, { boxOwnership: "ours" });
      expect((await row(made.id)).clientOwnBoxId).toBeNull();
    });

    it("ціна клієнта сильніша за прайс, «менеджер вказав» ціну вручну", async () => {
      const vip = await makeClient(t.db, { name: "Опт" });
      const { changeClientPrice } = await import("@/server/prices");
      await changeClientPrice(t.db, t.users.manager, {
        locationId: t.location,
        clientId: vip.id,
        iceTypeId: t.ice16,
        pricePerKg: "60",
        validFrom: "2026-01-01",
      });
      const own = await t.create({ clientId: vip.id });
      expect((await itemsOf(own.id))[0]?.price).toBe("60.00");
      const manual = await t.create({ price: "55,5" });
      expect(await row(manual.id)).toMatchObject({ priceManual: true, total: "1665.00" });
    });

    it("немає ціни ніде: позиція з нульовою ціною, підтвердити не вийде (D52)", async () => {
      const { id } = await t.create({ iceTypeId: t.ice3 });
      expect((await itemsOf(id))[0]?.price).toBe("0.00");
      expect((await row(id)).total).toBe("0.00");
    });

    it("порожня чернетка: без льоду й кг лише клієнт, локація, дата", async () => {
      const { id } = await t.create({ iceTypeId: null, kgSold: undefined });
      expect(await row(id)).toMatchObject({ kgSold: "0.000", kgToProduce: "0.000", total: "0.00" });
      expect((await itemsOf(id))[0]).toMatchObject({ title: "Лід", price: "0.00" });
    });

    it("телефон отримувача нормалізується, адреса має бути клієнта", async () => {
      const own = await t.db
        .insert(clientAddresses)
        .values({ clientId: t.client.id, kind: "delivery", addressText: "вул. Тестова, 1" })
        .returning();
      const ok = await t.create({ recipientPhone: "050 123 45 67", addressId: own[0]!.id });
      expect(await row(ok.id)).toMatchObject({
        recipientPhone: "+380501234567",
        addressId: own[0]!.id,
      });
      const stranger = await makeClient(t.db, { name: "Чужий" });
      await expect(t.create({ clientId: stranger.id, addressId: own[0]!.id })).rejects.toThrow(
        "Адреса не належить цьому клієнту.",
      );
    });

    it("некоректні дані відхиляються з повідомленням", async () => {
      const bad = async (overrides: Parameters<typeof t.create>[0], message: string) => {
        await expect(t.create(overrides), message).rejects.toThrow(message);
      };
      await bad({ orderDate: "2026-02-31" }, "Вкажіть дату замовлення.");
      await bad({ kgSold: "abc" }, "Кілограми мають бути числом.");
      await bad({ kgSold: -5 }, "Кілограми не можуть бути від'ємними.");
      await bad({ kgSold: 999999 }, "Забагато кілограмів");
      await bad({ deliveryMethod: "drone" as never }, "Оберіть спосіб доставки зі списку.");
      await bad({ recipientPhone: "123" }, "Не вдалося розпізнати телефон.");
      await bad({ boxCount: -1 }, "Кількість тари не може бути від'ємною.");
      await bad({ price: "abc" }, "Вкажіть ціну числом");
      await bad({ clientId: "00000000-0000-4000-8000-000000000000" }, "Клієнта не знайдено.");
      await bad({ locationId: "00000000-0000-4000-8000-000000000000" }, "Локацію не знайдено.");
      await bad({ iceTypeId: "00000000-0000-4000-8000-000000000000" }, "Тип льоду не знайдено.");
      await bad({ clientId: "не-uuid" }, "Некоректний ідентифікатор.");
    });

    it("видаленому клієнту замовлення не створити", async () => {
      const gone = await makeClient(t.db, { name: "Видалений", deletedAt: new Date() });
      await expect(t.create({ clientId: gone.id })).rejects.toThrow("Клієнта видалено");
    });

    it("створюють власник і менеджер, решті відмовлено", async () => {
      for (const role of USER_ROLES) {
        const attempt = t.create({}, t.users[role]);
        if (role === "owner" || role === "manager")
          await expect(attempt).resolves.toHaveProperty("id");
        else await expect(attempt, role).rejects.toThrow(ForbiddenError);
      }
    });

    it("створення пишеться в історію статусів з автором і в журнал", async () => {
      const { id } = await t.create();
      const card = await getOrder(t.db, t.users.manager, id);
      expect(card?.history).toHaveLength(1);
      expect(card?.history[0]).toMatchObject({
        fromStatus: null,
        toStatus: "draft",
        changedByName: "Тест manager",
      });
    });
  });

  describe("зміна замовлення (D58)", () => {
    const confirmed = async () => {
      const { id } = await t.create();
      await transitionOrder(t.db, t.users.manager, id, "confirmed");
      return id;
    };
    const inProduction = async () => {
      const id = await confirmed();
      await transitionOrder(t.db, t.users.production, id, "in_production");
      return id;
    };

    it("чернетка з «Новий клієнт»: вибір клієнта перераховує ціну, далі підтвердження (№2)", async () => {
      const placeholder = await makeClient(t.db, { name: "Новий клієнт", isPlaceholder: true });
      const real = await makeClient(t.db, { name: "Кав'ярня з сайту" });
      const { changeClientPrice } = await import("@/server/prices");
      await changeClientPrice(t.db, t.users.owner, {
        locationId: t.location,
        clientId: real.id,
        iceTypeId: t.ice16,
        pricePerKg: "64",
        validFrom: "2026-01-01",
      });
      const { id } = await t.create({ clientId: placeholder.id });
      await expect(transitionOrder(t.db, t.users.manager, id, "confirmed")).rejects.toThrow(
        "Новий клієнт",
      );
      // Той самий клієнт у формі не вважається зміною.
      await updateOrder(t.db, t.users.manager, id, { clientId: placeholder.id });
      await updateOrder(t.db, t.users.manager, id, { clientId: real.id });
      expect((await row(id)).clientId).toBe(real.id);
      expect((await itemsOf(id)).find((item) => item.kind === "ice")?.price).toBe("64.00");
      await transitionOrder(t.db, t.users.manager, id, "confirmed");
      expect((await row(id)).status).toBe("confirmed");
    });

    it("у чернетці зміна кг тягне за собою «виготовити», позицію й суму", async () => {
      const own = await makeClient(t.db, { name: "Надбавка 10", markupPercentOverride: "10.00" });
      const { id } = await t.create({ clientId: own.id, deliveryMethod: "np" });
      await updateOrder(t.db, t.users.manager, id, { kgSold: 40 });
      expect(await row(id)).toMatchObject({
        kgSold: "40.000",
        kgToProduce: "44.000",
        total: "3000.00",
      });
      expect((await itemsOf(id))[0]).toMatchObject({ qty: "40.000", price: "75.00" });
    });

    it("«виготовити», виправлене вручну, не перераховується", async () => {
      const { id } = await t.create({ deliveryMethod: "np" });
      await updateOrder(t.db, t.users.manager, id, { kgToProduce: 50 });
      await updateOrder(t.db, t.users.manager, id, { kgSold: 40 });
      expect((await row(id)).kgToProduce).toBe("50.000");
    });

    it("збереження без зміни кг і тари «виготовити» не чіпає, хоч надбавку в картці вже змінили (П14)", async () => {
      const own = await makeClient(t.db, { name: "Надбавка пізніше" });
      const [first, second] = await t.db.select({ id: boxTypes.id }).from(boxTypes).limit(2);
      const lines = [
        { boxTypeId: first!.id, count: 3 },
        { boxTypeId: second!.id, count: 3 },
      ];
      const { id } = await t.create({ clientId: own.id, deliveryMethod: "pickup", boxes: lines });
      await updateClient(t.db, t.users.manager, own.id, { markupPercentOverride: "10" });
      // Форма надсилає кг, спосіб отримання й тару при кожному збереженні.
      const resent = {
        kgSold: "30",
        deliveryMethod: "pickup" as const,
        boxes: [...lines].reverse(),
      };
      await updateOrder(t.db, t.users.manager, id, { ...resent, comment: "Зателефонувати" });
      expect(await row(id)).toMatchObject({ kgToProduce: "30.000", markupPercentApplied: "0.00" });
      await updateOrder(t.db, t.users.manager, id, { ...resent, boxes: [], kgSold: "40" });
      expect(await row(id)).toMatchObject({ kgToProduce: "44.000", markupPercentApplied: "10.00" });
    });

    it("спосіб доставки на надбавку не впливає: вона лише з картки клієнта", async () => {
      const own = await makeClient(t.db, { name: "Надбавка 10 б", markupPercentOverride: "10.00" });
      const { id } = await t.create({ clientId: own.id, deliveryMethod: "pickup" });
      expect((await row(id)).kgToProduce).toBe("33.000");
      await updateOrder(t.db, t.users.manager, id, { deliveryMethod: "np" });
      expect((await row(id)).kgToProduce).toBe("33.000");
      await updateOrder(t.db, t.users.manager, id, { deliveryMethod: "pickup" });
      expect((await row(id)).kgToProduce).toBe("33.000");
    });

    it("зміна типу льоду в чернетці бере нову ціну за прайсом і назву", async () => {
      await changeDefaultPrice(t.db, t.users.owner, {
        iceTypeId: t.ice3,
        pricePerKg: "90",
        validFrom: "2026-01-01",
      });
      const { id } = await t.create();
      await updateOrder(t.db, t.users.manager, id, { iceTypeId: t.ice3 });
      expect((await itemsOf(id))[0]).toMatchObject({ title: "Лід 3 мм", price: "90.00" });
      expect((await row(id)).total).toBe("2700.00");
    });

    it("ціна вручну зберігається, «порахувати за прайсом» повертає автоматичну", async () => {
      const { id } = await t.create();
      await updateOrder(t.db, t.users.manager, id, { price: "70" });
      expect(await row(id)).toMatchObject({ priceManual: true, total: "2100.00" });
      await updateOrder(t.db, t.users.manager, id, { iceTypeId: t.ice16, orderDate: "2026-11-14" });
      expect((await itemsOf(id))[0]?.price).toBe("70.00");
      await updateOrder(t.db, t.users.manager, id, { price: null });
      expect(await row(id)).toMatchObject({ priceManual: false, total: "2250.00" });
    });

    it("порожній набір змін нічого не робить, невідоме замовлення відхиляється", async () => {
      const { id } = await t.create();
      await expect(updateOrder(t.db, t.users.manager, id, {})).resolves.toBeUndefined();
      await expect(
        updateOrder(t.db, t.users.manager, "00000000-0000-4000-8000-000000000000", { kgSold: 1 }),
      ).rejects.toThrow("Замовлення не знайдено.");
    });

    it("у підтвердженому менеджер міняє кг, але не ціну; ціна лишається зафіксованою", async () => {
      const id = await confirmed();
      await updateOrder(t.db, t.users.manager, id, { kgSold: 20 });
      expect(await row(id)).toMatchObject({
        kgSold: "20.000",
        pricePerKgSnapshot: "75.00",
        total: "1500.00",
      });
      await expect(updateOrder(t.db, t.users.manager, id, { price: "70" })).rejects.toThrow(
        ForbiddenError,
      );
      await expect(updateOrder(t.db, t.users.owner, id, { price: "70" })).rejects.toThrow(
        "Змінити ціну",
      );
    });

    it("зміна прайсу не чіпає підтверджене замовлення, а нове бере нову ціну", async () => {
      const id = await confirmed();
      await changeDefaultPrice(t.db, t.users.owner, {
        iceTypeId: t.ice16,
        pricePerKg: "80",
        validFrom: "2026-11-01",
      });
      expect(await row(id)).toMatchObject({ pricePerKgSnapshot: "75.00", total: "2250.00" });
      const fresh = await t.create();
      expect((await itemsOf(fresh.id))[0]?.price).toBe("80.00");
      await changeDefaultPrice(t.db, t.users.owner, {
        iceTypeId: t.ice16,
        pricePerKg: "75",
        validFrom: "2026-11-02",
      });
    });

    it("у виробництві основні поля лише власник із приміткою, менеджер не може", async () => {
      const id = await inProduction();
      await expect(updateOrder(t.db, t.users.manager, id, { kgSold: 20 })).rejects.toThrow(
        ForbiddenError,
      );
      await expect(updateOrder(t.db, t.users.owner, id, { kgSold: 20 })).rejects.toThrow(
        "вкажіть причину",
      );
      await updateOrder(
        t.db,
        t.users.owner,
        id,
        { kgSold: 20 },
        { note: "  Клієнт зменшив обсяг " },
      );
      expect((await row(id)).kgSold).toBe("20.000");
      // №1: причина, автор і статус лишаються в історії замовлення.
      const { history } = (await getOrder(t.db, t.users.owner, id))!;
      expect(history.at(-1)).toMatchObject({
        fromStatus: "in_production",
        toStatus: "in_production",
        note: "Клієнт зменшив обсяг",
        changedByName: expect.any(String),
      });
    });

    it("старший локації міняє лише «виготовити» і коментар у своїй локації", async () => {
      const id = await confirmed();
      await updateOrder(t.db, t.users.location_lead, id, {
        kgToProduce: 36,
        comment: "Пакувати в два боксі",
      });
      expect(await row(id)).toMatchObject({
        kgToProduce: "36.000",
        comment: "Пакувати в два боксі",
      });
      await expect(updateOrder(t.db, t.users.location_lead, id, { kgSold: 10 })).rejects.toThrow(
        ForbiddenError,
      );
      await expect(
        updateOrder(t.db, t.users.location_lead, id, { internalComment: "секрет" }),
      ).rejects.toThrow(ForbiddenError);
      await expect(updateOrder(t.db, t.users.location_lead, id, { price: "1" })).rejects.toThrow(
        ForbiddenError,
      );
    });

    it("чужа локація, виробництво, бухгалтер і водій нічого не міняють", async () => {
      const id = await confirmed();
      await expect(updateOrder(t.db, t.otherLead, id, { kgToProduce: 36 })).rejects.toThrow(
        ForbiddenError,
      );
      for (const role of ["production", "accountant", "driver"] as const) {
        await expect(updateOrder(t.db, t.users[role], id, { comment: "х" }), role).rejects.toThrow(
          ForbiddenError,
        );
      }
    });

    it("внутрішній коментар міняють власник і менеджер, закриті й скасовані не міняються", async () => {
      const { id } = await t.create();
      await updateOrder(t.db, t.users.manager, id, { internalComment: "Постійний клієнт" });
      expect((await row(id)).internalComment).toBe("Постійний клієнт");
      await transitionOrder(t.db, t.users.manager, id, "cancelled", { note: "Помилка" });
      await expect(updateOrder(t.db, t.users.owner, id, { comment: "х" })).rejects.toThrow(
        ForbiddenError,
      );
    });

    it("замовлення, змінене між читанням і записом, не перезаписується мовчки", async () => {
      const { id } = await t.create();
      const stale = updateOrder(t.db, t.users.manager, id, { kgSold: 11 });
      await transitionOrder(t.db, t.users.manager, id, "confirmed");
      // Перший виклик міг устигнути до підтвердження; так чи інакше стан узгоджений і без помилки бази.
      await stale.catch((error) => expect(error).toBeInstanceOf(ValidationError));
      expect((await row(id)).status).toBe("confirmed");
    });
  });

  describe("видалення чернетки", () => {
    it("власник і менеджер видаляють чернетку, її не видно в списку й картці", async () => {
      const { id } = await t.create();
      await deleteDraftOrder(t.db, t.users.manager, id);
      expect(await getOrder(t.db, t.users.owner, id)).toBeNull();
      await expect(loadOrderRow(t.db, id)).rejects.toThrow("Замовлення не знайдено.");
      const listed = await listOrders(t.db, t.users.owner, {
        search: `№${(await t.db.select().from(orders).where(eq(orders.id, id)))[0]!.number}`,
      });
      expect(listed.items).toHaveLength(0);
    });

    it("підтверджене видалити не можна, лише скасувати; решті ролей відмовлено", async () => {
      const { id } = await t.create();
      await expect(deleteDraftOrder(t.db, t.users.location_lead, id)).rejects.toThrow(
        ForbiddenError,
      );
      await expect(deleteDraftOrder(t.db, t.users.accountant, id)).rejects.toThrow(ForbiddenError);
      await transitionOrder(t.db, t.users.manager, id, "confirmed");
      await expect(deleteDraftOrder(t.db, t.users.owner, id)).rejects.toThrow(
        "Видалити можна лише чернетку",
      );
    });
  });

  describe("список і пошук", () => {
    let other: { id: string; number: number | null };
    let nova: { id: string };
    const listNumbers = async (query: Parameters<typeof listOrders>[2], actor = t.users.owner) =>
      (await listOrders(t.db, actor, query)).items.map((item) => item.number);

    beforeAll(async () => {
      await t.db.delete(orders);
      const cafe = await makeClient(t.db, { name: "Список Кафе", managerId: t.users.manager.id });
      await t.create({ clientId: cafe.id, orderDate: "2026-11-10" });
      nova = await t.create({ clientId: cafe.id, orderDate: "2026-11-12", deliveryMethod: "np" });
      other = await t.create({ locationId: t.otherLocation, orderDate: "2026-11-12", kgSold: 5 });
      const done = await t.create({ orderDate: "2026-11-14" });
      await transitionOrder(t.db, t.users.manager, done.id, "confirmed");
    });

    it("нові дати першими, видалена чернетка прихована", async () => {
      const page = await listOrders(t.db, t.users.owner);
      expect(page.items.map((i) => i.orderDate)).toEqual([
        "2026-11-14",
        "2026-11-12",
        "2026-11-12",
        "2026-11-10",
      ]);
      expect(page.hasMore).toBe(false);
    });

    it("фільтри: діапазон дат, статус, спосіб доставки, локація, менеджер клієнта", async () => {
      expect(await listNumbers({ dateFrom: "2026-11-12", dateTo: "2026-11-12" })).toHaveLength(2);
      expect(await listNumbers({ statuses: ["confirmed"] })).toHaveLength(1);
      expect(await listNumbers({ statuses: ["draft", "confirmed"] })).toHaveLength(4);
      expect(await listNumbers({ deliveryMethod: "np" })).toEqual([(await row(nova.id)).number]);
      expect(await listNumbers({ locationId: t.otherLocation })).toEqual([other.number]);
      expect(await listNumbers({ managerId: t.users.manager.id })).toHaveLength(2);
    });

    it("пошук за номером (з «№» і без), кодом, назвою й частиною телефону клієнта", async () => {
      const n = (await row(nova.id)).number;
      expect(await listNumbers({ search: String(n) })).toContain(n);
      expect(await listNumbers({ search: `№ ${n}` })).toContain(n);
      // Пошук нечіткий (триграми): знаходить і схожу назву «Кафе Тест», тому перевіряємо наявність.
      const byName = await listNumbers({ search: "Список Кафе" });
      expect(byName).toContain(n);
      expect(byName.length).toBeGreaterThanOrEqual(2);
      expect(await listNumbers({ search: "кзкзкзкз" })).toEqual([]);
    });

    it("сторінки по `limit` з ознакою «є ще»", async () => {
      const first = await listOrders(t.db, t.users.owner, { limit: 3 });
      expect(first.items).toHaveLength(3);
      expect(first.hasMore).toBe(true);
      const rest = await listOrders(t.db, t.users.owner, { limit: 3, offset: 3 });
      expect(rest.items).toHaveLength(1);
      expect(rest.hasMore).toBe(false);
    });

    it("сміття у фільтрах відхиляється, а не ламає запит", async () => {
      await expect(listOrders(t.db, t.users.owner, { statuses: ["x" as never] })).rejects.toThrow(
        "Невідомий статус.",
      );
      await expect(listOrders(t.db, t.users.owner, { dateFrom: "вчора" })).rejects.toThrow(
        "Вкажіть дату",
      );
      await expect(listOrders(t.db, t.users.owner, { locationId: "ні" })).rejects.toThrow(
        "Некоректний ідентифікатор.",
      );
    });

    it("старший локації бачить лише свою локацію, навіть якщо просить чужу", async () => {
      const own = await listOrders(t.db, t.users.location_lead, { locationId: t.otherLocation });
      expect(own.items.every((item) => item.locationId === t.location)).toBe(true);
      expect(own.items.map((item) => item.number)).not.toContain(other.number);
      const theirs = await listOrders(t.db, t.otherLead, {});
      expect(theirs.items.map((item) => item.number)).toEqual([other.number]);
    });

    it("виробництво, водій без права на розділ, решта ролей читають", async () => {
      for (const role of USER_ROLES) {
        const attempt = listOrders(t.db, t.users[role], {});
        if (role === "production" || role === "driver")
          await expect(attempt, role).rejects.toThrow(ForbiddenError);
        else await expect(attempt, role).resolves.toHaveProperty("items");
      }
    });

    it("сума лише для ролей з правом на гроші, у відповіді немає заборонених полів", async () => {
      for (const role of ["owner", "manager", "accountant"] as const) {
        const page = await listOrders(t.db, t.users[role], {});
        expect(
          page.items.every((item) => item.total !== undefined),
          role,
        ).toBe(true);
        expect(findForbiddenFields(page, role), role).toEqual([]);
      }
      const lead = await listOrders(t.db, t.users.location_lead, {});
      expect(lead.items.length).toBeGreaterThan(0);
      expect(lead.items.every((item) => !("total" in item))).toBe(true);
      expect(findForbiddenFields(lead, "location_lead")).toEqual([]);
    });
  });

  describe("картка", () => {
    it("поля, імена довідників, позиції й історія", async () => {
      const { id } = await t.create({ deliveryMethod: "np", comment: "До 10:00" });
      const card = await getOrder(t.db, t.users.manager, id);
      expect(card).toMatchObject({
        id,
        status: "draft",
        clientName: "Кафе Тест",
        iceTypeName: "16 мм",
        locationName: expect.any(String),
        deliveryMethod: "np",
        comment: "До 10:00",
        total: "2250.00",
      });
      expect(card?.items).toHaveLength(1);
      expect(card?.items[0]).toMatchObject({ kind: "ice", price: "75.00", amount: "2250.00" });
    });

    it("власник і менеджер бачать внутрішній коментар, старший локації не бачить грошей і його", async () => {
      const { id } = await t.create({ internalComment: "Знижка за домовленістю" });
      expect(await getOrder(t.db, t.users.owner, id)).toHaveProperty(
        "internalComment",
        "Знижка за домовленістю",
      );
      const lead = await getOrder(t.db, t.users.location_lead, id);
      expect(lead).not.toBeNull();
      expect(lead).not.toHaveProperty("internalComment");
      expect(lead).not.toHaveProperty("total");
      expect(lead).not.toHaveProperty("pricePerKgSnapshot");
      expect(lead?.items[0]).not.toHaveProperty("price");
      expect(findForbiddenFields(lead, "location_lead")).toEqual([]);
      expect(
        findForbiddenFields(await getOrder(t.db, t.users.accountant, id), "accountant"),
      ).toEqual([]);
    });

    it("чуже замовлення для старшого локації це «не знайдено», а не «заборонено»", async () => {
      const { id } = await t.create({ locationId: t.otherLocation });
      expect(await getOrder(t.db, t.users.location_lead, id)).toBeNull();
      expect(await getOrder(t.db, t.otherLead, id)).not.toBeNull();
      expect(await getOrder(t.db, t.users.owner, id)).not.toBeNull();
    });

    it("невідоме, некоректне й видалене; виробництву відмовлено", async () => {
      expect(
        await getOrder(t.db, t.users.owner, "00000000-0000-4000-8000-000000000000"),
      ).toBeNull();
      await expect(getOrder(t.db, t.users.owner, "не-uuid")).rejects.toThrow(
        "Некоректний ідентифікатор.",
      );
      const { id } = await t.create();
      await expect(getOrder(t.db, t.users.production, id)).rejects.toThrow(ForbiddenError);
    });

    it("зміни ціни підтвердженого замовлення видно лише ролям з правом на гроші", async () => {
      const { id } = await t.create();
      await transitionOrder(t.db, t.users.manager, id, "confirmed");
      const { changeOrderPrice } = await import("@/server/order-status");
      await changeOrderPrice(t.db, t.users.owner, id, { pricePerKg: "70", note: "Знижка" });
      expect((await getOrder(t.db, t.users.owner, id))?.priceChanges).toHaveLength(1);
      expect((await getOrder(t.db, t.users.accountant, id))?.priceChanges).toHaveLength(1);
      expect(await getOrder(t.db, t.users.location_lead, id)).not.toHaveProperty("priceChanges");
    });
  });

  it("видалений клієнт не заважає читати старі замовлення", async () => {
    const { id } = await t.create();
    await t.db.update(clients).set({ deletedAt: new Date() }).where(eq(clients.id, t.client.id));
    expect(await getOrder(t.db, t.users.owner, id)).not.toBeNull();
    await t.db.update(clients).set({ deletedAt: null }).where(eq(clients.id, t.client.id));
  });

  it("чернетки із заявок лише на вкладці «Чернетки», не в списку й підсумках (D353)", async () => {
    const manual = await t.create({ orderDate: "2026-11-20" });
    const intake = await t.create({ orderDate: "2026-11-20" });
    await t.db.update(orders).set({ draftPayload: {} }).where(eq(orders.id, intake.id));
    const day = { dateFrom: "2026-11-20", dateTo: "2026-11-20" };
    const numbers = async (query: Parameters<typeof listOrders>[2]) =>
      (await listOrders(t.db, t.users.owner, query)).items.map((item) => item.number);
    // Звичайний список: ручна чернетка є, із заявки немає; підсумок рахує так само.
    expect(await numbers(day)).toContain(manual.number);
    expect(await numbers(day)).not.toContain(intake.number);
    expect((await summarizeOrders(t.db, t.users.owner, day)).orders).toBe(
      (await numbers(day)).length,
    );
    // Статус «Чернетка» у фільтрі показує й чернетки із заявок.
    expect(await numbers({ ...day, statuses: ["draft"] })).toContain(intake.number);
  });

  it("поточна дата тестів зафіксована", () => {
    expect(ORDER_DATE).toBe("2026-11-13");
    expect(createOrder).toBeTypeOf("function");
  });
});
