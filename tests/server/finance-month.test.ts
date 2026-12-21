import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { clients } from "@/db/schema";
import { addCo2Receipt } from "@/server/finance/co2";
import { addExpense, getFixedPage } from "@/server/finance/expenses";
import {
  closeMonth,
  getMonthPage,
  reopenMonth,
  setCommissionRate,
  setUsdRate,
} from "@/server/finance/month";
import { buildReport, commissionKopecks } from "@/server/finance/month-rules";
import { ForbiddenError } from "@/server/guards";
import { transitionOrder } from "@/server/order-status";
import { shiftMonth } from "@/utils/month";
import { type OrderTestContext, setupOrderTests } from "./order-helpers";

const MONTH = "2026-11";
const TODAY = "2026-12-05";

describe("правила підсумків місяця (B15)", () => {
  it("комісія: кг × ставка з округленням; без ставки нуль", () => {
    expect(commissionKopecks(1_500, 233)).toBe(350);
    expect(commissionKopecks(1_000, null)).toBe(0);
  });

  it("результат = доходи − CO2 − витрати − комісії, разом по всіх колонках", () => {
    const report = buildReport({
      month: MONTH,
      usdRate: null,
      columns: [
        {
          locationId: "a",
          name: "А",
          revenue: { ice: 1000, delivery: 100, boxes: 50, other: 10 },
          otherIncome: [{ label: "інше", kopecks: 40 }],
          co2: { orders: 300, writeoffs: 20, shortageGrams: 0 },
          expenses: [{ label: "оренда", kopecks: 200 }],
          commissions: [{ profileId: "m", name: "М", grams: 10_000, rateKopecks: 3 }],
        },
        {
          locationId: null,
          name: "Спільні",
          revenue: { ice: 0, delivery: 0, boxes: 0, other: 0 },
          otherIncome: [],
          co2: { orders: 0, writeoffs: 0, shortageGrams: 0 },
          expenses: [{ label: "бухгалтер", kopecks: 100 }],
          commissions: [],
        },
      ],
    });
    expect(report.columns[0]).toMatchObject({ income: 1200, costs: 550, result: 650 });
    expect(report.total).toEqual({ income: 1200, costs: 650, result: 550 });
  });

  it("сусідні місяці через рік", () => {
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
  });
});

describe("місяць фінрезультату: серверні функції", () => {
  let t: OrderTestContext;

  beforeAll(async () => {
    t = await setupOrderTests();
    await t.db
      .update(clients)
      .set({ managerId: t.users.manager.id })
      .where(eq(clients.id, t.client.id));
    await addCo2Receipt(
      t.db,
      t.users.owner,
      { locationId: t.location, receivedOn: "2026-11-01", kg: 1000, pricePerKg: 30 },
      TODAY,
    );
    const { id } = await t.create({
      kgSold: 30,
      kgToProduce: "33",
      deliveryMethod: "our_delivery",
      deliveryPrice: 300,
    });
    await transitionOrder(t.db, t.users.owner, id, "confirmed");
    await t.create({ kgSold: 100 });
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });

  const page = (month = MONTH) => getMonthPage(t.db, t.users.owner, { month, today: TODAY });
  const columnOf = async (month = MONTH) =>
    (await page(month)).report.columns.find((c) => c.locationId === t.location)!;

  it("бачить і змінює лише власник", async () => {
    for (const actor of [t.users.manager, t.users.accountant]) {
      await expect(getMonthPage(t.db, actor)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(setUsdRate(t.db, actor, { month: MONTH, usdRate: 42 })).rejects.toBeInstanceOf(
        ForbiddenError,
      );
      await expect(closeMonth(t.db, actor, { month: MONTH }, TODAY)).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    }
  });

  it("дохід за видами з замовлень без чернеток, CO2 і комісія менеджера клієнта", async () => {
    let column = await columnOf();
    expect(column.revenue).toEqual({ ice: 225_000, delivery: 30_000, boxes: 0, other: 0 });
    expect(column.commissions).toMatchObject([{ grams: 30_000, rateKopecks: null, kopecks: 0 }]);
    // 33 кг льоду × норма × 30 ₴; норми в тестовій базі ще немає.
    expect(column.co2.orders).toBe(0);

    await setCommissionRate(t.db, t.users.owner, {
      profileId: t.users.manager.id,
      month: "2026-10",
      ratePerKg: "2,5",
    });
    column = await columnOf();
    expect(column.commissions[0]).toMatchObject({ rateKopecks: 250, kopecks: 7_500 });
    // Ставка не діє на місяці до її початку.
    expect((await page("2026-09")).managers.find((m) => m.rate !== null)).toBeUndefined();
  });

  it("закриття: лише завершений місяць, із курсом долара; цифри фіксуються", async () => {
    await expect(closeMonth(t.db, t.users.owner, { month: "2026-12" }, TODAY)).rejects.toThrow(
      "ще не завершився",
    );
    await expect(closeMonth(t.db, t.users.owner, { month: MONTH }, TODAY)).rejects.toThrow(
      "курс долара",
    );
    await setUsdRate(t.db, t.users.owner, { month: MONTH, usdRate: "41,5" });
    await closeMonth(t.db, t.users.owner, { month: MONTH }, TODAY);
    const before = (await page()).report;
    expect(before.usdRate).toBe(41.5);

    const { id } = await t.create({ kgSold: 10 });
    await transitionOrder(t.db, t.users.owner, id, "confirmed");
    await setCommissionRate(t.db, t.users.owner, {
      profileId: t.users.manager.id,
      month: "2026-10",
      ratePerKg: 9,
    }).catch(() => undefined);
    expect((await page()).report).toEqual(before);
    const fuel = (await getFixedPage(t.db, t.users.owner)).categories.find(
      (c) => c.name === "Паливо",
    )!.id;
    for (const attempt of [
      setUsdRate(t.db, t.users.owner, { month: MONTH, usdRate: 40 }),
      addExpense(
        t.db,
        t.users.owner,
        { spentOn: `${MONTH}-10`, categoryId: fuel, locationId: null, amount: "5", note: "" },
        TODAY,
      ),
      closeMonth(t.db, t.users.owner, { month: MONTH }, TODAY),
    ]) {
      await expect(attempt).rejects.toThrow("Місяць закрито");
    }

    await reopenMonth(t.db, t.users.owner, { month: MONTH });
    expect((await columnOf()).revenue.ice).toBe(300_000);
    await expect(reopenMonth(t.db, t.users.owner, { month: MONTH })).rejects.toThrow("не закрито");
  });
});
