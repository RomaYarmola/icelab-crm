import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boxTypes, orderItems, orders } from "@/db/schema";
import { ForbiddenError } from "@/server/guards";
import { getClientRentPriceOption, getOrderFormPrices } from "@/server/order-form";
import { buildEditDefaults } from "@/components/ordersPage/orderFormDefaults";
import { getOrder, updateOrder } from "@/server/orders";
import { setClientBoxRentPrice } from "@/server/prices";
import { changeBoxPrice, listBoxPrices, resolveBoxPrice } from "@/server/product-prices";
import { makeClient } from "../db/helpers";
import { type OrderTestContext, setupOrderTests } from "./order-helpers";

/** Оренда бокса за одну відправку (D363): прайс за видом бокса, ціна клієнта, позиції замовлення. */
describe("оренда боксів (D363)", () => {
  let t: OrderTestContext;
  let mini: string;
  let small: string;
  let long: string;
  const DATE = "2026-12-20";

  const typeId = async (code: string) =>
    (await t.db.select().from(boxTypes).where(eq(boxTypes.code, code)))[0]!.id;
  const rentRows = (orderId: string) =>
    t.db
      .select({
        title: orderItems.title,
        qty: orderItems.qty,
        price: orderItems.price,
        boxTypeId: orderItems.boxTypeId,
      })
      .from(orderItems)
      .where(
        and(
          eq(orderItems.orderId, orderId),
          eq(orderItems.kind, "other"),
          isNull(orderItems.productId),
          isNotNull(orderItems.boxTypeId),
        ),
      );
  const totalOf = async (orderId: string) =>
    (await t.db.select({ total: orders.total }).from(orders).where(eq(orders.id, orderId)))[0]!
      .total;

  beforeAll(async () => {
    t = await setupOrderTests();
    mini = await typeId("mini_9");
    small = await typeId("ours_small_19");
    long = await typeId("ours_long_46");
    // Ціни Романа (18.12.2026). Міграція вносить їх у базу з уже наявними видами боксів; у тестовій
    // базі види з'являються після міграцій, тому ціни вносимо тут.
    for (const boxTypeId of [mini, small]) {
      await changeBoxPrice(t.db, t.users.owner, {
        productCode: "box_rent",
        boxTypeId,
        pricePerUnit: "200",
        validFrom: "2026-01-01",
      });
    }
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });

  describe("прайс оренди", () => {
    it("ціна за видом бокса: 200 ₴ за 9 л і 19 л, для 46 л ціни немає", async () => {
      expect(await resolveBoxPrice(t.db, mini, DATE, "box_rent")).toBe("200.00");
      expect(await resolveBoxPrice(t.db, small, DATE, "box_rent")).toBe("200.00");
      expect(await resolveBoxPrice(t.db, long, DATE, "box_rent")).toBeNull();
      // Ціни продажу окремо від оренди.
      expect(await resolveBoxPrice(t.db, mini, DATE, "box")).not.toBe("200.00");
    });

    it("нову ціну від дати вносить лише власник; історія окремо від продажу", async () => {
      await expect(
        changeBoxPrice(t.db, t.users.manager, {
          productCode: "box_rent",
          boxTypeId: long,
          pricePerUnit: "250",
          validFrom: "2027-01-01",
        }),
      ).rejects.toThrow(ForbiddenError);
      await changeBoxPrice(t.db, t.users.owner, {
        productCode: "box_rent",
        boxTypeId: long,
        pricePerUnit: "250",
        validFrom: "2027-01-01",
      });
      const rent = await listBoxPrices(t.db, t.users.manager, "box_rent");
      expect(rent.filter((row) => row.boxTypeId === long).map((row) => row.pricePerUnit)).toEqual([
        "250.00",
      ]);
      const sale = await listBoxPrices(t.db, t.users.manager);
      expect(sale.some((row) => row.pricePerUnit === "250.00")).toBe(false);
      expect(await resolveBoxPrice(t.db, long, DATE, "box_rent")).toBeNull();
      expect(await resolveBoxPrice(t.db, long, "2027-01-02", "box_rent")).toBe("250.00");
    });

    it("форма замовлення отримує прайс оренди лише з правом на прайс", async () => {
      const forManager = await getOrderFormPrices(t.db, t.users.manager);
      expect(forManager.boxRentPrices[mini]).toBe("200.00");
      const forLead = await getOrderFormPrices(t.db, t.users.location_lead);
      expect(forLead.boxRentPrices).toEqual({});
    });
  });

  describe("ціна оренди клієнта", () => {
    it("ставить менеджер, порожнє поле повертає прайс; бухгалтер не міняє", async () => {
      const client = await makeClient(t.db, { name: "Оренда по 100" });
      await setClientBoxRentPrice(t.db, t.users.manager, { clientId: client.id, price: "100" });
      expect(await getClientRentPriceOption(t.db, t.users.manager, client.id)).toEqual({
        rentPrice: "100.00",
        noDeposit: false,
      });
      await expect(
        setClientBoxRentPrice(t.db, t.users.accountant, { clientId: client.id, price: "90" }),
      ).rejects.toThrow(ForbiddenError);
      await setClientBoxRentPrice(t.db, t.users.manager, { clientId: client.id, price: " " });
      expect(await getClientRentPriceOption(t.db, t.users.manager, client.id)).toMatchObject({
        rentPrice: null,
      });
      await expect(
        setClientBoxRentPrice(t.db, t.users.manager, { clientId: client.id, price: "-5" }),
      ).rejects.toThrow("Вкажіть ціну числом");
    });
  });

  describe("позиції оренди в замовленні", () => {
    it("за прайсом: рядок на вид бокса, кількість × ціна, входить у суму", async () => {
      const order = await t.create({
        orderDate: DATE,
        boxes: [
          { boxTypeId: small, count: 2 },
          { boxTypeId: mini, count: 1 },
        ],
        rentBoxes: [
          { boxTypeId: small, count: 2 },
          { boxTypeId: mini, count: 1 },
        ],
      });
      const rows = await rentRows(order.id);
      expect(rows.map((row) => [row.title, row.qty, row.price]).sort()).toEqual([
        ["Оренда бокса Малий 19 л", "2.000", "200.00"],
        ["Оренда бокса Міні 9 л", "1.000", "200.00"],
      ]);
      // 30 кг × 75 + оренда 600.
      expect(await totalOf(order.id)).toBe("2850.00");
    });

    it("своя ціна клієнта сильніша за прайс і діє для будь-якого бокса", async () => {
      const client = await makeClient(t.db, { name: "Постійний з орендою" });
      await setClientBoxRentPrice(t.db, t.users.manager, { clientId: client.id, price: 100 });
      const order = await t.create({
        clientId: client.id,
        orderDate: DATE,
        boxes: [{ boxTypeId: long, count: 1 }],
        rentBoxes: [{ boxTypeId: long, count: 1 }],
      });
      expect(await rentRows(order.id)).toMatchObject([
        { title: "Оренда бокса Довгий 46 л", qty: "1.000", price: "100.00" },
      ]);
    });

    it("без ціни оренди замовлення не зберігається, доки суму не вписали", async () => {
      await expect(
        t.create({
          orderDate: DATE,
          boxes: [{ boxTypeId: long, count: 1 }],
          rentBoxes: [{ boxTypeId: long, count: 1 }],
        }),
      ).rejects.toThrow("Немає ціни оренди для «Довгий 46 л»");
      const order = await t.create({
        orderDate: DATE,
        boxes: [{ boxTypeId: long, count: 1 }],
        rentBoxes: [{ boxTypeId: long, count: 1 }],
        rentPrice: "300",
      });
      expect(await rentRows(order.id)).toMatchObject([
        { title: "Оренда бокса", qty: "1.000", price: "300.00", boxTypeId: long },
      ]);
    });

    it("виправлена сума стає одним рядком; та сама сума лишає рядки за видами", async () => {
      const same = await t.create({
        orderDate: DATE,
        boxes: [{ boxTypeId: small, count: 2 }],
        rentBoxes: [{ boxTypeId: small, count: 2 }],
        rentPrice: "400",
      });
      expect(await rentRows(same.id)).toMatchObject([
        { title: "Оренда бокса Малий 19 л", qty: "2.000", price: "200.00" },
      ]);
      const fixed = await t.create({
        orderDate: DATE,
        boxes: [{ boxTypeId: small, count: 2 }],
        rentBoxes: [{ boxTypeId: small, count: 2 }],
        rentPrice: "350",
      });
      expect(await rentRows(fixed.id)).toMatchObject([
        { title: "Оренда бокса", qty: "1.000", price: "350.00" },
      ]);
    });

    it("ручна сума за два види ділиться між ними, форма пам'ятає обидва (D444)", async () => {
      const rentBoxes = [
        { boxTypeId: small, count: 2 },
        { boxTypeId: mini, count: 1 },
      ];
      const order = await t.create({
        orderDate: DATE,
        boxes: rentBoxes,
        rentBoxes,
        rentPrice: "500",
      });
      const rented = async () =>
        buildEditDefaults((await getOrder(t.db, t.users.manager, order.id))!).boxLines.map(
          (line) => line.rented,
        );
      const prices = async () => (await rentRows(order.id)).map((row) => row.price).sort();
      expect(await prices()).toEqual(["166.67", "333.33"]);
      expect(await totalOf(order.id)).toBe("2750.00");
      expect(await rented()).toEqual([true, true]);
      // Іншу суму вписали без переліку боксів: види не губляться.
      await updateOrder(t.db, t.users.manager, order.id, { rentPrice: "100.01" });
      expect(await totalOf(order.id)).toBe("2350.01");
      expect(await rented()).toEqual([true, true]);
    });

    it("бокс клієнта в оренду не дати", async () => {
      const clientType = await typeId("client_box");
      await expect(
        t.create({ orderDate: DATE, rentBoxes: [{ boxTypeId: clientType, count: 1 }] }),
      ).rejects.toThrow("в оренду його не дати");
    });

    it("зміна: інша кількість перераховує оренду, порожній список її прибирає", async () => {
      const order = await t.create({
        orderDate: DATE,
        boxes: [{ boxTypeId: small, count: 1 }],
        rentBoxes: [{ boxTypeId: small, count: 1 }],
      });
      await updateOrder(t.db, t.users.manager, order.id, {
        boxes: [{ boxTypeId: small, count: 3 }],
        rentBoxes: [{ boxTypeId: small, count: 3 }],
      });
      expect(await rentRows(order.id)).toMatchObject([{ qty: "3.000", price: "200.00" }]);
      // Без `rentBoxes` оренду не чіпаємо.
      await updateOrder(t.db, t.users.manager, order.id, { comment: "Без змін оренди" });
      expect(await rentRows(order.id)).toHaveLength(1);
      await updateOrder(t.db, t.users.manager, order.id, { rentBoxes: [] });
      expect(await rentRows(order.id)).toEqual([]);
      expect(await totalOf(order.id)).toBe("2250.00");
    });
  });
});
