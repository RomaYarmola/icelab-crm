import { and, asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { clients, iceTypes, orderItems, orderPriceChanges, orders } from "@/db/schema";
import { findForbiddenFields } from "@/server/dto";
import { repeatLastOrder } from "@/server/order-duplicates";
import { changeOrderPrice, transitionOrder } from "@/server/order-status";
import { getEditProduceContext, getOrder, listOrders, updateOrder } from "@/server/orders";
import { changeDefaultPrice } from "@/server/prices";
import { listProductionQueue } from "@/server/production";
import { computeLinesProduce } from "@/utils/orderMath";
import { makeClient } from "../db/helpers";
import { ORDER_DATE, type OrderTestContext, setupOrderTests } from "./order-helpers";

describe("кілька видів льоду в замовленні (D269)", () => {
  let t: OrderTestContext;
  let ice19: string;

  beforeAll(async () => {
    t = await setupOrderTests();
    await changeDefaultPrice(t.db, t.users.owner, {
      iceTypeId: t.ice3,
      pricePerKg: "90",
      validFrom: "2026-01-01",
    });
    // 19 мм лишається без ціни: на ньому перевіряємо відмову.
    ice19 = (await t.db.select().from(iceTypes).where(eq(iceTypes.code, "19mm")))[0]!.id;
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });

  const row = async (id: string) => (await t.db.select().from(orders).where(eq(orders.id, id)))[0]!;
  const iceItems = (orderId: string) =>
    t.db
      .select()
      .from(orderItems)
      .where(and(eq(orderItems.orderId, orderId), eq(orderItems.kind, "ice")))
      .orderBy(asc(orderItems.sort));
  const pairs = async (orderId: string) =>
    (await iceItems(orderId)).map((item) => [item.title, Number(item.qty), Number(item.price)]);

  /** 30 кг 16 мм (75 ₴) і 5 кг 3 мм (90 ₴). */
  const twoTypes = (overrides: Parameters<OrderTestContext["create"]>[0] = {}) =>
    t.create({ extraIce: [{ iceTypeId: t.ice3, kgSold: 5 }], ...overrides });

  it("кожен вид має свої кг і ціну з прайсу, а замовлення зберігає підсумок", async () => {
    const { id } = await twoTypes();
    expect(await pairs(id)).toEqual([
      ["Лід 16 мм", 30, 75],
      ["Лід 3 мм", 5, 90],
    ]);
    const order = await row(id);
    expect(order.iceTypeId).toBe(t.ice16);
    expect(Number(order.kgSold)).toBe(35);
    expect(Number(order.kgToProduce)).toBe(35);
    expect(Number(order.total)).toBe(30 * 75 + 5 * 90);
  });

  it("не приймає той самий вид двічі, вид без кілограмів і другий вид без першого", async () => {
    await expect(t.create({ extraIce: [{ iceTypeId: t.ice16, kgSold: 5 }] })).rejects.toThrow(
      "двічі",
    );
    await expect(t.create({ extraIce: [{ iceTypeId: t.ice3, kgSold: 0 }] })).rejects.toThrow(
      "Вкажіть кілограми для льоду 3 мм",
    );
    await expect(
      t.create({ iceTypeId: null, extraIce: [{ iceTypeId: t.ice3, kgSold: 5 }] }),
    ).rejects.toThrow("Оберіть вид льоду для першого рядка");
  });

  it("підтвердження фіксує ціну кожного виду", async () => {
    const { id } = await twoTypes({
      extraIce: [{ iceTypeId: t.ice3, kgSold: 5, price: "100" }],
    });
    await transitionOrder(t.db, t.users.manager, id, "confirmed");
    expect(Number((await row(id)).pricePerKgSnapshot)).toBe(75);
    expect(await pairs(id)).toEqual([
      ["Лід 16 мм", 30, 75],
      ["Лід 3 мм", 5, 100],
    ]);
  });

  it("не підтверджує, коли для одного з видів немає ціни, і називає його", async () => {
    const { id } = await t.create({ extraIce: [{ iceTypeId: ice19, kgSold: 5 }] });
    await expect(transitionOrder(t.db, t.users.manager, id, "confirmed")).rejects.toThrow(
      "Немає ціни для льоду 19 мм",
    );
    expect((await row(id)).status).toBe("draft");
  });

  it("зміна: інші кг, прибраний і доданий вид; з одним видом діють поля замовлення", async () => {
    const { id } = await twoTypes();
    await updateOrder(t.db, t.users.manager, id, {
      kgSold: 20,
      extraIce: [{ iceTypeId: t.ice3, kgSold: 10 }],
    });
    expect(await pairs(id)).toEqual([
      ["Лід 16 мм", 20, 75],
      ["Лід 3 мм", 10, 90],
    ]);
    expect(Number((await row(id)).kgSold)).toBe(30);

    await updateOrder(t.db, t.users.manager, id, { extraIce: [] });
    expect(await pairs(id)).toEqual([["Лід 16 мм", 20, 75]]);
    const single = await row(id);
    expect(Number(single.kgSold)).toBe(20);
    expect(Number(single.total)).toBe(20 * 75);
    const [item] = await iceItems(id);
    expect(item!.iceTypeId).toBeNull();

    await updateOrder(t.db, t.users.manager, id, {
      extraIce: [{ iceTypeId: t.ice3, kgSold: 4 }],
    });
    expect(await pairs(id)).toEqual([
      ["Лід 16 мм", 20, 75],
      ["Лід 3 мм", 4, 90],
    ]);
    expect(Number((await row(id)).total)).toBe(20 * 75 + 4 * 90);
  });

  it("поміняні місцями види зберігають свої ціни", async () => {
    const { id } = await twoTypes({ extraIce: [{ iceTypeId: t.ice3, kgSold: 5, price: "100" }] });
    await updateOrder(t.db, t.users.manager, id, {
      iceTypeId: t.ice3,
      kgSold: 5,
      extraIce: [{ iceTypeId: t.ice16, kgSold: 30 }],
    });
    expect(await pairs(id)).toEqual([
      ["Лід 3 мм", 5, 100],
      ["Лід 16 мм", 30, 75],
    ]);
    expect((await row(id)).iceTypeId).toBe(t.ice3);
  });

  it("вид, доданий у підтверджене замовлення, одразу отримує ціну з прайсу", async () => {
    const { id } = await t.create();
    await transitionOrder(t.db, t.users.manager, id, "confirmed");
    await expect(
      updateOrder(t.db, t.users.manager, id, { extraIce: [{ iceTypeId: ice19, kgSold: 5 }] }),
    ).rejects.toThrow("Немає ціни для льоду 19 мм");
    await updateOrder(t.db, t.users.manager, id, {
      extraIce: [{ iceTypeId: t.ice3, kgSold: 5 }],
    });
    expect(await pairs(id)).toEqual([
      ["Лід 16 мм", 30, 75],
      ["Лід 3 мм", 5, 90],
    ]);
    await expect(
      updateOrder(t.db, t.users.manager, id, {
        extraIce: [{ iceTypeId: t.ice3, kgSold: 5, price: "1" }],
      }),
    ).rejects.toThrow("Ціну замовлення змінити не можна");
  });

  it("власник міняє ціну вибраного виду, історія називає його", async () => {
    const { id } = await twoTypes();
    await transitionOrder(t.db, t.users.manager, id, "confirmed");
    const second = (await iceItems(id))[1]!;
    await changeOrderPrice(t.db, t.users.owner, id, {
      itemId: second.id,
      pricePerKg: "80",
      note: "знижка",
    });
    expect(await pairs(id)).toEqual([
      ["Лід 16 мм", 30, 75],
      ["Лід 3 мм", 5, 80],
    ]);
    expect(Number((await row(id)).pricePerKgSnapshot)).toBe(75);
    const [change] = await t.db
      .select()
      .from(orderPriceChanges)
      .where(eq(orderPriceChanges.orderId, id));
    expect(change!.note).toBe("Лід 3 мм: знижка");
    expect(Number(change!.oldPrice)).toBe(90);
  });

  it("список і картка називають усі види; без права на гроші цін немає", async () => {
    const own = await makeClient(t.db, { name: "Два Льоди" });
    const { id } = await twoTypes({ clientId: own.id });
    const page = await listOrders(t.db, t.users.owner, { clientId: own.id });
    expect(page.items[0]!.iceTypeName).toBe("16 мм, 3 мм");

    const card = (await getOrder(t.db, t.users.owner, id))!;
    expect(card.iceLines.map((line) => [line.iceTypeName, Number(line.price)])).toEqual([
      ["16 мм", 75],
      ["3 мм", 90],
    ]);
    const forLead = (await getOrder(t.db, t.users.location_lead, id))!;
    expect(forLead.iceLines).toHaveLength(2);
    expect(findForbiddenFields(forLead, "location_lead")).toEqual([]);
  });

  it("цех бачить кожен вид, рахує їх окремо і міняє «виготовити» по видах", async () => {
    const date = "2026-12-01";
    const { id } = await twoTypes({
      orderDate: date,
      products: [{ code: "nitrogen", qty: 2 }],
    });
    await transitionOrder(t.db, t.users.manager, id, "confirmed");
    const queue = await listProductionQueue(t.db, t.users.location_lead, { date });
    const card = queue.cards.find((candidate) => candidate.id === id)!;
    expect(card.iceLines.map((line) => [line.iceTypeName, Number(line.kgToProduce)])).toEqual([
      ["16 мм", 30],
      ["3 мм", 5],
    ]);
    expect(card.workshopProducts).toEqual([{ name: "Рідкий азот", qty: 2, unit: "кг" }]);
    expect(queue.summary.byIce.map((ice) => [ice.iceTypeName, ice.kgPlanned])).toEqual([
      ["3 мм", 5],
      ["16 мм", 30],
    ]);
    expect(findForbiddenFields(queue, "location_lead")).toEqual([]);

    await updateOrder(t.db, t.users.location_lead, id, {
      produceByType: [{ iceTypeId: t.ice3, kgToProduce: 7 }],
    });
    expect((await iceItems(id)).map((item) => Number(item.kgToProduce))).toEqual([30, 7]);
    expect(Number((await row(id)).kgToProduce)).toBe(37);
    expect((await getEditProduceContext(t.db, t.users.owner, id)).suggestedByType).toEqual({
      [t.ice16]: true,
      [t.ice3]: false,
    });
    // Виправлене вручну не перераховується, коли змінили кілограми.
    await updateOrder(t.db, t.users.owner, id, {
      kgSold: 40,
      extraIce: [{ iceTypeId: t.ice3, kgSold: 5 }],
    });
    expect((await iceItems(id)).map((item) => Number(item.kgToProduce))).toEqual([40, 7]);
  });

  it("надбавка клієнта рахується на кожен вид", async () => {
    const extra = await makeClient(t.db, { name: "З надбавкою" });
    await t.db.update(clients).set({ markupPercentOverride: "10" }).where(eq(clients.id, extra.id));
    const { id } = await t.create({
      clientId: extra.id,
      extraIce: [{ iceTypeId: t.ice3, kgSold: 20 }],
    });
    expect((await iceItems(id)).map((item) => Number(item.kgToProduce))).toEqual([33, 22]);
    expect(Number((await row(id)).kgToProduce)).toBe(55);
  });

  it("місткість боксів обмежує види разом, але не нижче проданого", () => {
    expect(computeLinesProduce([30, 20], 10, 52)).toEqual([32, 20]);
    expect(computeLinesProduce([30, 20], 10, 40)).toEqual([30, 20]);
    expect(computeLinesProduce([30, 20], 10, null)).toEqual([33, 22]);
    expect(computeLinesProduce([30], 10, 32)).toEqual([32]);
  });

  it("«як минулого разу» переносить усі види", async () => {
    const regular = await makeClient(t.db, { name: "Постійний" });
    await twoTypes({ clientId: regular.id, orderDate: ORDER_DATE });
    const template = (await repeatLastOrder(t.db, t.users.manager, regular.id))!;
    expect(Number(template.kgSold)).toBe(30);
    expect(template.extraIce.map((line) => [line.iceTypeId, Number(line.kgSold)])).toEqual([
      [t.ice3, 5],
    ]);
  });
});
