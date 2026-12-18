import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boxTypes, orderItems, orders, products } from "@/db/schema";
import { listOpenDeposits } from "@/server/deposits";
import { ForbiddenError } from "@/server/guards";
import { getMonthSummary } from "@/server/month-summary";
import { getOrderFormPrices } from "@/server/order-form";
import { transitionOrder } from "@/server/order-status";
import { getOrder, setDepositOutcome, updateOrder } from "@/server/orders";
import { setClientBoxRentPrice } from "@/server/prices";
import { changeBoxPrice } from "@/server/product-prices";
import { makeClient } from "../db/helpers";
import { type OrderTestContext, setupOrderTests } from "./order-helpers";

/** Застава за орендовані бокси (D365): прайс, клієнт «Без застави», сума, виручка, позначки. */
describe("застава за бокс (D365)", () => {
  let t: OrderTestContext;
  let mini: string;
  let small: string;
  let long: string;
  // Окремий місяць: у звітах лише замовлення цього файла.
  const DATE = "2027-02-10";
  const MONTH = "2027-02";

  const typeId = async (code: string) =>
    (await t.db.select().from(boxTypes).where(eq(boxTypes.code, code)))[0]!.id;
  const depositRows = async (orderId: string) =>
    t.db
      .select({ title: orderItems.title, qty: orderItems.qty, price: orderItems.price })
      .from(orderItems)
      .innerJoin(products, eq(products.id, orderItems.productId))
      .where(and(eq(orderItems.orderId, orderId), eq(products.code, "box_deposit")));
  const totalOf = async (orderId: string) =>
    (await t.db.select({ total: orders.total }).from(orders).where(eq(orders.id, orderId)))[0]!
      .total;
  /** 10 кг × 75 + оренда Малого 19 л 200 (+ застава 300 за прайсом). */
  const rentOrder = (overrides: Parameters<OrderTestContext["create"]>[0] = {}) =>
    t.create({
      orderDate: DATE,
      kgSold: 10,
      boxes: [{ boxTypeId: small, count: 1 }],
      rentBoxes: [{ boxTypeId: small, count: 1 }],
      ...overrides,
    });

  beforeAll(async () => {
    t = await setupOrderTests();
    mini = await typeId("mini_9");
    small = await typeId("ours_small_19");
    long = await typeId("ours_long_46");
    // Ціни Романа (18.12.2026); у тестовій базі види боксів з'являються після міграцій.
    for (const boxTypeId of [mini, small]) {
      await changeBoxPrice(t.db, t.users.owner, {
        productCode: "box_rent",
        boxTypeId,
        pricePerUnit: "200",
        validFrom: "2026-01-01",
      });
      await changeBoxPrice(t.db, t.users.owner, {
        productCode: "box_deposit",
        boxTypeId,
        pricePerUnit: "300",
        validFrom: "2026-01-01",
      });
    }
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });

  describe("сума застави", () => {
    it("форма отримує прайс застави лише з правом на прайс", async () => {
      expect((await getOrderFormPrices(t.db, t.users.manager)).boxDepositPrices[small]).toBe(
        "300.00",
      );
      expect((await getOrderFormPrices(t.db, t.users.location_lead)).boxDepositPrices).toEqual({});
    });

    it("за прайсом: рядок на вид бокса, входить у суму замовлення", async () => {
      const order = await rentOrder({
        boxes: [
          { boxTypeId: small, count: 2 },
          { boxTypeId: mini, count: 1 },
        ],
        rentBoxes: [
          { boxTypeId: small, count: 2 },
          { boxTypeId: mini, count: 1 },
        ],
      });
      expect(
        (await depositRows(order.id)).map((row) => [row.title, row.qty, row.price]).sort(),
      ).toEqual([
        ["Застава за бокс Малий 19 л", "2.000", "300.00"],
        ["Застава за бокс Міні 9 л", "1.000", "300.00"],
      ]);
      // 750 + оренда 600 + застава 900.
      expect(await totalOf(order.id)).toBe("2250.00");
    });

    it("клієнт «Без застави»: застави немає, хіба що суму вписали", async () => {
      const client = await makeClient(t.db, { name: "Постійний без застави" });
      await setClientBoxRentPrice(t.db, t.users.manager, {
        clientId: client.id,
        price: "",
        noDeposit: true,
      });
      const plain = await rentOrder({ clientId: client.id });
      expect(await depositRows(plain.id)).toEqual([]);
      const once = await rentOrder({ clientId: client.id, depositPrice: "250" });
      expect(await depositRows(once.id)).toMatchObject([
        { title: "Застава за бокс", qty: "1.000", price: "250.00" },
      ]);
    });

    it("нуль прибирає заставу, інша сума стає одним рядком", async () => {
      expect(await depositRows((await rentOrder({ depositPrice: "0" })).id)).toEqual([]);
      expect(await depositRows((await rentOrder({ depositPrice: "500" })).id)).toMatchObject([
        { title: "Застава за бокс", price: "500.00" },
      ]);
      expect(await depositRows((await rentOrder({ depositPrice: "300" })).id)).toMatchObject([
        { title: "Застава за бокс Малий 19 л", price: "300.00" },
      ]);
    });

    it("вид бокса без застави в прайсі застави не має, замовлення зберігається", async () => {
      const order = await rentOrder({
        boxes: [{ boxTypeId: long, count: 1 }],
        rentBoxes: [{ boxTypeId: long, count: 1 }],
        rentPrice: "250",
      });
      expect(await depositRows(order.id)).toEqual([]);
    });

    it("зміна кількості перераховує заставу, порожній список її прибирає", async () => {
      const order = await rentOrder();
      await updateOrder(t.db, t.users.manager, order.id, {
        boxes: [{ boxTypeId: small, count: 2 }],
        rentBoxes: [{ boxTypeId: small, count: 2 }],
      });
      expect(await depositRows(order.id)).toMatchObject([{ qty: "2.000", price: "300.00" }]);
      await updateOrder(t.db, t.users.manager, order.id, { depositPrice: "450" });
      expect(await depositRows(order.id)).toMatchObject([
        { title: "Застава за бокс", price: "450.00" },
      ]);
      await updateOrder(t.db, t.users.manager, order.id, { rentBoxes: [] });
      expect(await depositRows(order.id)).toEqual([]);
    });
  });

  describe("позначки, список і виручка", () => {
    it("позначає власник і менеджер; бухгалтер ні; без застави не позначити", async () => {
      const order = await rentOrder();
      await expect(
        setDepositOutcome(t.db, t.users.accountant, { orderId: order.id, outcome: "returned" }),
      ).rejects.toThrow(ForbiddenError);
      const none = await t.create({ orderDate: DATE });
      await expect(
        setDepositOutcome(t.db, t.users.manager, { orderId: none.id, outcome: "returned" }),
      ).rejects.toThrow("немає застави");
      await setDepositOutcome(t.db, t.users.manager, {
        orderId: order.id,
        outcome: "returned",
        note: "Переказ на картку",
      });
      expect((await getOrder(t.db, t.users.manager, order.id))?.deposit).toMatchObject({
        amount: "300.00",
        outcome: "returned",
        note: "Переказ на картку",
      });
      // Старший локації сум не бачить, тож і застави в картці.
      expect((await getOrder(t.db, t.users.location_lead, order.id))?.deposit).toBeUndefined();
    });

    it("закриту заставу не змінити, доки позначку не скасували", async () => {
      const order = await rentOrder();
      await setDepositOutcome(t.db, t.users.manager, { orderId: order.id, outcome: "kept" });
      await expect(
        updateOrder(t.db, t.users.manager, order.id, { depositPrice: "100" }),
      ).rejects.toThrow("вже закрито");
      await setDepositOutcome(t.db, t.users.manager, { orderId: order.id, outcome: null });
      await updateOrder(t.db, t.users.manager, order.id, { depositPrice: "100" });
      expect(await depositRows(order.id)).toMatchObject([{ price: "100.00" }]);
    });

    it("список застав: лише незакриті, без чернеток; бачать ролі з сумами", async () => {
      const open = await rentOrder();
      const returned = await rentOrder();
      const draft = await rentOrder();
      for (const order of [open, returned]) {
        await transitionOrder(t.db, t.users.owner, order.id, "confirmed");
      }
      await setDepositOutcome(t.db, t.users.manager, { orderId: returned.id, outcome: "returned" });
      const { items } = await listOpenDeposits(t.db, t.users.manager);
      const ids = items.map((item) => item.orderId);
      expect(ids).toContain(open.id);
      expect(ids).not.toContain(returned.id);
      expect(ids).not.toContain(draft.id);
      expect(items.find((item) => item.orderId === open.id)).toMatchObject({
        amount: "300.00",
        boxesText: "1 × Малий 19 л",
      });
      await expect(listOpenDeposits(t.db, t.users.location_lead)).rejects.toThrow(ForbiddenError);
    });

    it("у виручку застава не йде, неповернений бокс рахується продажем бокса", async () => {
      const before = (await getMonthSummary(t.db, t.users.owner, { month: MONTH })).totals;
      const held = await rentOrder();
      const kept = await rentOrder();
      for (const order of [held, kept]) {
        await transitionOrder(t.db, t.users.owner, order.id, "confirmed");
      }
      await setDepositOutcome(t.db, t.users.manager, { orderId: kept.id, outcome: "kept" });
      const after = (await getMonthSummary(t.db, t.users.owner, { month: MONTH })).totals;
      const diff = (field: "total" | "boxes") => Number(after[field]) - Number(before[field]);
      // Дві по 750 + 200 оренди; застава лише неповерненого бокса (300) як продаж бокса.
      expect(diff("total")).toBe(2 * 950 + 300);
      expect(diff("boxes")).toBe(300);
    });
  });
});
