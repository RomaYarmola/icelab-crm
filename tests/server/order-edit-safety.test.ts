import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildEditDefaults } from "@/components/ordersPage/orderFormDefaults";
import { boxTypes, iceTypes, orders } from "@/db/schema";
import { getOrderFormPrices } from "@/server/order-form";
import { transitionOrder } from "@/server/order-status";
import { getOrder, updateOrder } from "@/server/orders";
import { markOrdersSeen } from "@/server/production";
import { createProduct, updateProduct } from "@/server/products";
import { type OrderTestContext, setupOrderTests } from "./order-helpers";

describe("зміна замовлення нічого не губить", () => {
  let t: OrderTestContext;
  let box: string;
  beforeAll(async () => {
    t = await setupOrderTests();
    box = (await t.db.select().from(boxTypes).where(eq(boxTypes.code, "mini_9")))[0]!.id;
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });
  const row = async (id: string) => (await t.db.select().from(orders).where(eq(orders.id, id)))[0]!;
  const confirmedGoods = async () => {
    const { id } = await t.create({
      iceTypeId: null,
      kgSold: undefined,
      boxSales: [{ boxTypeId: box, qty: 1, price: 500 }],
    });
    await transitionOrder(t.db, t.users.manager, id, "confirmed");
    return id;
  };

  it("лід, доданий у підтверджене замовлення без льоду, має ціну з прайсу", async () => {
    const id = await confirmedGoods();
    await updateOrder(t.db, t.users.manager, id, { iceTypeId: t.ice16, kgSold: 20 });
    expect(await row(id)).toMatchObject({ total: "2000.00", pricePerKgSnapshot: "75.00" });
  });

  it("лід без ціни в прайсі в підтверджене не додається", async () => {
    const id = await confirmedGoods();
    await expect(
      updateOrder(t.db, t.users.manager, id, { iceTypeId: t.ice3, kgSold: 20 }),
    ).rejects.toThrow("Немає ціни");
    expect((await row(id)).total).toBe("500.00");
  });

  it("два види льоду в підтверджене без льоду: перший теж не безкоштовний", async () => {
    const id = await confirmedGoods();
    const [other] = await t.db
      .insert(iceTypes)
      .values({ code: "test_ice", name: "Тестовий лід" })
      .returning();
    await expect(
      updateOrder(t.db, t.users.manager, id, {
        iceTypeId: other!.id,
        kgSold: 10,
        extraIce: [{ iceTypeId: t.ice16, kgSold: 10 }],
      }),
    ).rejects.toThrow("Немає ціни");
    expect((await row(id)).total).toBe("500.00");
  });

  it("товар, вимкнений у довіднику, лишається у формі й після збереження", async () => {
    const product = await createProduct(t.db, t.users.owner, {
      name: "Азот тест",
      unit: "кг",
      producedByWorkshop: true,
      deliveryMethods: ["pickup"],
    });
    const { id } = await t.create({
      deliveryMethod: "pickup",
      products: [{ code: product.code, qty: 5, price: 100 }],
    });
    const before = (await row(id)).total;
    await updateProduct(t.db, t.users.owner, product.id, {
      name: "Азот тест",
      producedByWorkshop: true,
      deliveryMethods: ["pickup"],
      isActive: false,
    });
    const card = (await getOrder(t.db, t.users.manager, id))!;
    const { products } = await getOrderFormPrices(
      t.db,
      t.users.manager,
      card.items.flatMap((item) => (item.productId ? [item.productId] : [])),
    );
    const defaults = buildEditDefaults(card, products);
    expect(defaults.products).toHaveLength(1);
    await updateOrder(t.db, t.users.manager, id, { products: defaults.products });
    expect((await row(id)).total).toBe(before);
    // У нове замовлення вимкнений товар не додати.
    await expect(
      t.create({ products: [{ code: product.code, qty: 1, price: 1 }] }),
    ).rejects.toThrow();
  });

  it.each(["draft", "cancelled"] as const)(
    "після повернення через «%s» замовлення для цеху знову «Нове»",
    async (via) => {
      const { id } = await t.create({ orderDate: "2026-12-29" });
      await transitionOrder(t.db, t.users.owner, id, "confirmed");
      await markOrdersSeen(t.db, t.users.location_lead, { date: "2026-12-29" });
      expect((await row(id)).seenByProductionAt).not.toBeNull();
      if (via === "cancelled") {
        await transitionOrder(t.db, t.users.owner, id, "cancelled", { note: "помилка" });
      }
      await transitionOrder(t.db, t.users.owner, id, "draft", { note: "зміни" });
      await updateOrder(t.db, t.users.manager, id, { kgSold: 90 });
      await transitionOrder(t.db, t.users.owner, id, "confirmed");
      expect((await row(id)).seenByProductionAt).toBeNull();
    },
  );
});
