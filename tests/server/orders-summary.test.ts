import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { transitionOrder } from "@/server/order-status";
import { summarizeOrders } from "@/server/orders";
import { changeDefaultPrice } from "@/server/prices";
import { makeClient } from "../db/helpers";
import { type OrderTestContext, setupOrderTests } from "./order-helpers";

describe("підсумок над списком замовлень (D324)", () => {
  let t: OrderTestContext;

  beforeAll(async () => {
    t = await setupOrderTests();
    await changeDefaultPrice(t.db, t.users.owner, {
      iceTypeId: t.ice3,
      pricePerKg: "90",
      validFrom: "2026-01-01",
    });
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });

  it("рахує кг за видами, скасовані, чергу цеху й клієнтів за фільтрами списку", async () => {
    const first = await makeClient(t.db, { name: "Підсумок Перший" });
    const second = await makeClient(t.db, { name: "Підсумок Другий" });
    // 30 кг 16 мм і 5 кг 3 мм, підтверджене: у черзі цеху.
    const both = await t.create({
      clientId: first.id,
      extraIce: [{ iceTypeId: t.ice3, kgSold: 5 }],
    });
    await transitionOrder(t.db, t.users.manager, both.id, "confirmed");
    // 30 кг 16 мм, чернетка.
    await t.create({ clientId: second.id });
    // Скасоване не входить у кг.
    const cancelled = await t.create({ clientId: second.id, kgSold: 100 });
    await transitionOrder(t.db, t.users.manager, cancelled.id, "cancelled", { note: "Тест" });

    const summary = await summarizeOrders(t.db, t.users.owner, { search: "Підсумок" });
    expect(summary.orders).toBe(3);
    expect(summary.cancelled).toBe(1);
    expect(summary.kg).toBe(65);
    expect(summary.byIceType).toEqual([
      { name: "16 мм", kg: 60 },
      { name: "3 мм", kg: 5 },
    ]);
    expect(summary.inQueue).toBe(1);
    expect(summary.kgToProduce).toBe(35);
    expect(summary.clients).toBe(2);
  });

  it("роль із локацією без локації не бачить нічого", async () => {
    const summary = await summarizeOrders(t.db, { ...t.users.location_lead, locationId: null });
    expect(summary).toMatchObject({ orders: 0, kg: 0, byIceType: [] });
  });
});
