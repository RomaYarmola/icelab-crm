import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listClients } from "@/server/clients";
import { changeClientPrice } from "@/server/prices";
import { transitionOrder } from "@/server/order-status";
import { addDays, todayIso } from "@/utils/isoDate";
import { makeClient } from "../db/helpers";
import { type OrderTestContext, setupOrderTests } from "./order-helpers";

describe("обсяг клієнта в списку (D329)", () => {
  let t: OrderTestContext;

  beforeAll(async () => {
    t = await setupOrderTests();
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });

  it("кг за 30 днів і останнє замовлення без чернеток, скасованих і майбутніх", async () => {
    const today = todayIso();
    const client = await makeClient(t.db, { name: "Обсяг Тест" });
    const recent = await t.create({
      clientId: client.id,
      kgSold: 40,
      orderDate: addDays(today, -3),
    });
    await transitionOrder(t.db, t.users.manager, recent.id, "confirmed");
    // Чернетка, давнє, майбутнє й скасоване не входять у 30 днів.
    await t.create({ clientId: client.id, kgSold: 7, orderDate: addDays(today, -1) });
    const old = await t.create({ clientId: client.id, kgSold: 9, orderDate: addDays(today, -60) });
    await transitionOrder(t.db, t.users.manager, old.id, "confirmed");
    const future = await t.create({ clientId: client.id, kgSold: 5, orderDate: addDays(today, 5) });
    await transitionOrder(t.db, t.users.manager, future.id, "confirmed");
    const cancelled = await t.create({
      clientId: client.id,
      kgSold: 100,
      orderDate: addDays(today, -2),
    });
    await transitionOrder(t.db, t.users.manager, cancelled.id, "cancelled", { note: "Тест" });

    const owner = await listClients(t.db, t.users.owner, { search: "Обсяг Тест" });
    expect(owner.items.find((item) => item.id === client.id)).toMatchObject({
      kgLast30: 40,
      lastOrderDate: addDays(today, -3),
    });

    const lead = await listClients(t.db, t.users.location_lead, { search: "Обсяг Тест" });
    for (const item of lead.items)
      expect(item).toMatchObject({ kgLast30: null, lastOrderDate: null });
  });

  it("ціна в рядку (D349): своя в локації, інакше прайс; локація з шапки фільтрує й міняє ціну", async () => {
    const today = todayIso();
    const client = await makeClient(t.db, { name: "Ціна Тест" });
    const order = await t.create({
      clientId: client.id,
      kgSold: 20,
      orderDate: addDays(today, -2),
    });
    await transitionOrder(t.db, t.users.manager, order.id, "confirmed");
    // Своя ціна лише в локації замовлення; в іншій локації діє прайс (75 ₴ за 16 мм).
    await changeClientPrice(t.db, t.users.owner, {
      clientId: client.id,
      iceTypeId: t.ice16,
      locationId: t.location,
      pricePerKg: "70",
      validFrom: "2026-01-01",
    });

    const all = await listClients(t.db, t.users.owner, { search: "Ціна Тест" });
    const item = all.items.find((row) => row.id === client.id);
    expect(item?.price).toMatchObject({ iceTypeName: "16 мм" });
    expect(Number(item?.price?.pricePerKg)).toBe(70);

    const here = await listClients(t.db, t.users.owner, {
      search: "Ціна Тест",
      locationId: t.location,
    });
    expect(here.items.map((row) => row.id)).toContain(client.id);

    // В іншій локації в клієнта замовлень немає: його там не показуємо.
    const there = await listClients(t.db, t.users.owner, {
      search: "Ціна Тест",
      locationId: t.otherLocation,
    });
    expect(there.items.map((row) => row.id)).not.toContain(client.id);

    // Ролі без права на ціни клієнтів ціни не отримують.
    const lead = await listClients(t.db, t.users.location_lead, { search: "Ціна Тест" });
    for (const row of lead.items) expect(row.price).toBeUndefined();
  });
});
