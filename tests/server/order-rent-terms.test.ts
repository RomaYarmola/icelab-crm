import { and, asc, eq, isNotNull, isNull } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { boxTypes, orderItems, orders, orderSchedules } from "@/db/schema";
import { mergeClients } from "@/server/client-merge";
import { createSchedule, runSchedules } from "@/server/order-schedules";
import { transitionOrder } from "@/server/order-status";
import { updateOrder } from "@/server/orders";
import { changeBoxPrice } from "@/server/product-prices";
import { makeClient } from "../db/helpers";
import { type OrderTestContext, setupOrderTests } from "./order-helpers";

const NOW = new Date("2026-12-14T10:00:00Z");

describe("оренда, застава й платник: графік і зміна клієнта", () => {
  let t: OrderTestContext;
  let clientId: string;
  let small: string;
  let smallName: string;

  beforeAll(async () => {
    t = await setupOrderTests();
    const type = (await t.db.select().from(boxTypes)).find((x) => x.code === "ours_small_19")!;
    small = type.id;
    smallName = type.name;
    for (const [productCode, pricePerUnit] of [
      ["box_rent", "200"],
      ["box_deposit", "300"],
    ] as const) {
      await changeBoxPrice(t.db, t.users.owner, {
        productCode,
        boxTypeId: small,
        pricePerUnit,
        validFrom: "2026-01-01",
      });
    }
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });
  beforeEach(async () => {
    clientId = (await makeClient(t.db, { name: "Клієнт" })).id;
  });

  const row = async (id: string) => (await t.db.select().from(orders).where(eq(orders.id, id)))[0]!;
  const itemsOf = (id: string) =>
    t.db.select().from(orderItems).where(eq(orderItems.orderId, id)).orderBy(asc(orderItems.title));
  const rented = (count = 2, over: Parameters<OrderTestContext["create"]>[0] = {}) =>
    t.create({
      clientId,
      orderDate: "2026-12-14",
      boxes: [{ boxTypeId: small, count }],
      rentBoxes: [{ boxTypeId: small, count }],
      ...over,
    });
  const repeat = async (orderId: string) => {
    await transitionOrder(t.db, t.users.owner, orderId, "confirmed");
    const { scheduleId } = await createSchedule(
      t.db,
      t.users.owner,
      orderId,
      { weekdays: [3] },
      NOW,
    );
    const [next] = await t.db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.scheduleId, scheduleId),
          isNotNull(orders.scheduleDate),
          isNull(orders.deletedAt),
        ),
      )
      .orderBy(asc(orders.orderDate));
    return { scheduleId, next: next! };
  };

  it("графік переносить оренду й заставу справжніми позиціями", async () => {
    const { id } = await rented();
    const { next } = await repeat(id);
    // 30 кг × 75 + 2 × 200 + 2 × 300
    expect(next.total).toBe("3250.00");
    const rows = (await itemsOf(next.id)).filter((item) => item.kind === "other");
    expect(rows).toHaveLength(2);
    expect(rows.every((item) => item.boxTypeId === small)).toBe(true);
  });

  it("графік зберігає суми, вписані вручну", async () => {
    const { id } = await rented(2, { rentPrice: "350", depositPrice: "0" });
    const { next } = await repeat(id);
    expect(next.total).toBe("2600.00");
  });

  it("графік, збережений зі старим зліпком, створює справжню оренду й заставу", async () => {
    const { id } = await t.create({ clientId, orderDate: "2026-12-14" });
    const { scheduleId } = await repeat(id);
    const [schedule] = await t.db
      .select()
      .from(orderSchedules)
      .where(eq(orderSchedules.id, scheduleId));
    await t.db
      .update(orderSchedules)
      .set({
        template: {
          ...(schedule!.template as object),
          boxes: [{ boxTypeId: small, count: 1 }],
          products: [{ code: "box_deposit", qty: "1.000" }],
          items: [
            {
              kind: "other",
              title: `Оренда бокса ${smallName}`,
              qty: 1,
              unit: "шт",
              price: "200.00",
            },
          ],
        },
      })
      .where(eq(orderSchedules.id, scheduleId));
    const before = new Set(
      (await t.db.select().from(orders).where(eq(orders.scheduleId, scheduleId))).map((r) => r.id),
    );
    expect(await runSchedules(t.db, new Date("2027-01-04T01:00:00Z"))).toMatchObject({ failed: 0 });
    const fresh = (
      await t.db.select().from(orders).where(eq(orders.scheduleId, scheduleId))
    ).filter((r) => !before.has(r.id));
    expect(fresh.length).toBeGreaterThan(0);
    expect(fresh[0]!.total).toBe("2750.00");
    const other = (await itemsOf(fresh[0]!.id)).filter((item) => item.kind === "other");
    expect(other.map((item) => item.boxTypeId)).toEqual([small, small]);
  });

  it("графік зберігає платника Нової Пошти", async () => {
    const { id } = await t.create({
      clientId,
      orderDate: "2026-12-14",
      deliveryMethod: "np",
      npPayer: "Sender",
      recipientPhone: "+380501234567",
    });
    expect((await repeat(id)).next.npPayer).toBe("Sender");
  });

  it("після об'єднання клієнтів графік дубля створює замовлення головному", async () => {
    const main = await makeClient(t.db, { name: "Головний" });
    const { id } = await t.create({ clientId, orderDate: "2026-12-14" });
    const { scheduleId } = await repeat(id);
    await mergeClients(t.db, t.users.owner, main.id, clientId);
    const run = await runSchedules(t.db, new Date("2027-01-18T01:00:00Z"));
    expect(run.failed).toBe(0);
    const rows = await t.db.select().from(orders).where(eq(orders.scheduleId, scheduleId));
    expect(rows.some((r) => r.orderDate >= "2027-02-01")).toBe(true);
    expect(rows.every((r) => r.clientId === main.id)).toBe(true);
  });

  it("чернетка: з іншим клієнтом оренда й застава за його умовами", async () => {
    const vip = await makeClient(t.db, {
      name: "Постійний",
      noBoxDeposit: true,
      boxRentPrice: "100",
    });
    const { id } = await rented(1, { kgSold: 10 });
    expect((await row(id)).total).toBe("1250.00");
    await updateOrder(t.db, t.users.manager, id, { clientId: vip.id });
    expect((await row(id)).total).toBe("850.00");
    // І навпаки: застава, якої в попереднього клієнта не було, з'являється.
    await updateOrder(t.db, t.users.manager, id, { clientId });
    expect((await row(id)).total).toBe("1250.00");
  });

  it("чернетка: сума оренди, вписана вручну, лишається", async () => {
    const vip = await makeClient(t.db, { name: "Інший", boxRentPrice: "100" });
    const { id } = await rented(1, { kgSold: 10, rentPrice: "150" });
    await updateOrder(t.db, t.users.manager, id, { clientId: vip.id });
    expect((await row(id)).total).toBe("1200.00");
  });
});
