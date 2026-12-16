import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { rowsOf } from "@/db/rows";
import { orders, salesPlans } from "@/db/schema";
import { ValidationError } from "@/server/errors";
import { ForbiddenError } from "@/server/guards";
import { transitionOrder } from "@/server/order-status";
import { getPlanFact, saveSalesPlan } from "@/server/sales-plan";
import { type OrderTestContext, setupOrderTests } from "./order-helpers";

describe("план/факт продажів (D322)", () => {
  let t: OrderTestContext;

  beforeAll(async () => {
    t = await setupOrderTests();
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });
  beforeEach(async () => {
    await t.db.update(orders).set({ deletedAt: new Date() });
    await t.db.delete(salesPlans);
  });

  const order = async (date: string, kg: number, locationId = t.location) => {
    const { id } = await t.create({ orderDate: date, kgSold: kg, locationId }, t.users.owner);
    await transitionOrder(t.db, t.users.owner, id, "confirmed");
  };
  const months = (kg: Record<number, string>) =>
    Array.from({ length: 12 }, (_, index) => kg[index] ?? "");

  it("факт і минулий рік із підтверджених замовлень, план із внесеного", async () => {
    await order("2026-03-05", 30);
    await order("2026-03-20", 13);
    // Ціни 2025 року в тестовому прайсі немає: підтверджене замовлення переносимо в минулий рік.
    const { id: lastYearId } = await t.create(
      { orderDate: "2026-01-10", kgSold: 20 },
      t.users.owner,
    );
    await transitionOrder(t.db, t.users.owner, lastYearId, "confirmed");
    await t.db.update(orders).set({ orderDate: "2025-03-10" }).where(eq(orders.id, lastYearId));
    // Чернетка у факт не йде.
    await t.create({ orderDate: "2026-03-07", kgSold: 100 }, t.users.owner);
    await saveSalesPlan(t.db, t.users.owner, {
      year: 2026,
      locationId: t.location,
      kg: months({ 2: "50", 3: "60" }),
    });
    const data = await getPlanFact(t.db, t.users.owner, { year: 2026 });
    const march = data.months[2]!;
    expect(march).toEqual({ month: "2026-03", plan: 50, fact: 43, lastYear: 20 });
    expect(data.months[0]!.plan).toBeNull();
    expect(data.months[3]!.plan).toBe(60);
    expect(data.plans?.find((p) => p.locationId === t.location)?.kg[2]).toBe(50);
  });

  it("локація: план і факт лише вибраної; роль з локацією бачить свою", async () => {
    await order("2026-05-05", 10);
    await order("2026-05-06", 7, t.otherLocation);
    await saveSalesPlan(t.db, t.users.owner, {
      year: 2026,
      locationId: t.location,
      kg: months({ 4: "40" }),
    });
    await saveSalesPlan(t.db, t.users.owner, {
      year: 2026,
      locationId: t.otherLocation,
      kg: months({ 4: "15" }),
    });
    const all = await getPlanFact(t.db, t.users.owner, { year: 2026 });
    expect(all.months[4]).toMatchObject({ plan: 55, fact: 17 });
    const other = await getPlanFact(t.db, t.users.owner, {
      year: 2026,
      locationId: t.otherLocation,
    });
    expect(other.months[4]).toMatchObject({ plan: 15, fact: 7 });
    const manager = await getPlanFact(t.db, t.users.manager, { year: 2026 });
    expect(manager.plans).toBeNull();
  });

  it("порожнє поле прибирає план, зміна пише журнал; вносить лише власник", async () => {
    await saveSalesPlan(t.db, t.users.owner, {
      year: 2026,
      locationId: t.location,
      kg: months({ 0: "100" }),
    });
    await saveSalesPlan(t.db, t.users.owner, {
      year: 2026,
      locationId: t.location,
      kg: months({ 0: "120" }),
    });
    const [row] = await t.db.select().from(salesPlans).where(eq(salesPlans.month, "2026-01-01"));
    expect(Number(row!.kg)).toBe(120);
    expect(row!.createdBy).toBe(t.users.owner.id);
    const audit = rowsOf<{ action: string }>(
      await t.db.execute(
        sql`select action from audit_log where table_name = 'sales_plans' order by at`,
      ),
    );
    expect(audit.map((entry) => entry.action)).toEqual(
      expect.arrayContaining(["insert", "update"]),
    );
    await saveSalesPlan(t.db, t.users.owner, {
      year: 2026,
      locationId: t.location,
      kg: months({}),
    });
    expect(await t.db.select().from(salesPlans)).toHaveLength(0);

    await expect(
      saveSalesPlan(t.db, t.users.manager, { year: 2026, locationId: t.location, kg: months({}) }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      saveSalesPlan(t.db, t.users.owner, {
        year: 2026,
        locationId: t.location,
        kg: months({ 1: "-5" }),
      }),
    ).rejects.toThrow(ValidationError);
    await expect(
      saveSalesPlan(t.db, t.users.owner, {
        year: 2026,
        locationId: t.location,
        kg: months({ 1: "abc" }),
      }),
    ).rejects.toThrow(ValidationError);
  });
});
