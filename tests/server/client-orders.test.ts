import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ForbiddenError } from "@/server/guards";
import {
  CLIENT_MONTHS,
  CLIENT_ORDERS_PAGE_SIZE,
  listClientMonthlyKg,
  listClientOrders,
} from "@/server/client-orders";
import { listOrders } from "@/server/orders";
import { makeClient, makeOrder } from "../db/helpers";
import { type OrderTestContext, setupOrderTests } from "./order-helpers";

const TODAY = "2026-11-20";

describe("вкладка «Замовлення» в картці клієнта (D244)", () => {
  let t: OrderTestContext;
  let clientId: string;

  beforeAll(async () => {
    t = await setupOrderTests();
    clientId = (await makeClient(t.db, { name: "Клієнт для вкладки" })).id;
    const other = (await makeClient(t.db, { name: "Інший клієнт" })).id;
    const base = {
      clientId,
      locationId: t.location,
      iceTypeId: t.ice16,
      total: "100.00",
      pricePerKgSnapshot: "10.00",
    };

    // 25 підтверджених замовлень у листопаді: більше за одну частину.
    for (let day = 1; day <= 25; day += 1) {
      await makeOrder(t.db, {
        ...base,
        number: 1000 + day,
        orderDate: `2026-11-${String(day).padStart(2, "0")}`,
        status: "confirmed",
        kgSold: "10.000",
      });
    }
    // Що не рахується в кг: чернетка, скасоване, видалене, інший клієнт, задовго, після сьогоднішнього місяця.
    await makeOrder(t.db, { ...base, orderDate: "2026-10-05", status: "draft", kgSold: "500" });
    await makeOrder(t.db, {
      ...base,
      orderDate: "2026-10-06",
      status: "cancelled",
      kgSold: "500",
      cancelReason: "Тест",
    });
    await makeOrder(t.db, {
      ...base,
      orderDate: "2026-10-07",
      status: "closed",
      kgSold: "500",
      deletedAt: new Date(),
    });
    await makeOrder(t.db, { ...base, clientId: other, orderDate: "2026-10-08", status: "paid" });
    await makeOrder(t.db, { ...base, orderDate: "2025-11-30", status: "closed", kgSold: "70" });
    await makeOrder(t.db, { ...base, orderDate: "2026-12-01", status: "confirmed", kgSold: "70" });
    // Рахується: жовтень, закрите й оплачене; грудень 2025 (перший місяць вікна).
    await makeOrder(t.db, { ...base, orderDate: "2026-10-10", status: "closed", kgSold: "12.5" });
    await makeOrder(t.db, { ...base, orderDate: "2026-10-31", status: "paid", kgSold: "7.5" });
    await makeOrder(t.db, { ...base, orderDate: "2025-12-01", status: "shipped", kgSold: "3" });
    // Інша локація: її не бачить старший цієї локації.
    await makeOrder(t.db, {
      ...base,
      locationId: t.otherLocation,
      orderDate: "2026-09-15",
      status: "closed",
      kgSold: "40",
    });
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });

  describe("останні замовлення частинами по 20", () => {
    it("перша частина: 20 нових замовлень лише цього клієнта, є продовження", async () => {
      const page = await listClientOrders(t.db, t.users.manager, clientId);
      expect(CLIENT_ORDERS_PAGE_SIZE).toBe(20);
      expect(page.items).toHaveLength(20);
      expect(page.hasMore).toBe(true);
      expect(page.items.every((item) => item.clientId === clientId)).toBe(true);
      expect(page.items[0]!.orderDate).toBe("2026-12-01");
      const dates = page.items.map((item) => item.orderDate);
      expect([...dates].sort().reverse()).toEqual(dates);
    });

    it("«Показати ще» довантажує решту без повторів", async () => {
      const first = await listClientOrders(t.db, t.users.manager, clientId);
      const rest = await listOrders(t.db, t.users.manager, {
        clientId,
        offset: first.items.length,
        limit: CLIENT_ORDERS_PAGE_SIZE,
      });
      const ids = [...first.items, ...rest.items].map((item) => item.id);
      expect(new Set(ids).size).toBe(ids.length);
      // 25 + 7 цього клієнта без видаленого = 33 (чернетки теж видно в списку).
      expect(ids).toHaveLength(33);
      expect(rest.hasMore).toBe(false);
    });

    it("сума є в менеджера й бухгалтера, у старшого локації її немає", async () => {
      const [manager] = (await listClientOrders(t.db, t.users.manager, clientId)).items;
      expect(manager!.total).toBe("100.00");
      const [accountant] = (await listClientOrders(t.db, t.users.accountant, clientId)).items;
      expect(accountant!.total).toBe("100.00");
      const lead = await listClientOrders(t.db, t.users.location_lead, clientId);
      expect(lead.items.every((item) => item.total === undefined)).toBe(true);
    });

    it("старший локації бачить лише свою локацію, чужий старший нічого", async () => {
      const all = await listOrders(t.db, t.users.owner, { clientId, limit: 100 });
      expect(all.items.some((item) => item.locationId === t.otherLocation)).toBe(true);
      const lead = await listOrders(t.db, t.users.location_lead, { clientId, limit: 100 });
      expect(lead.items.every((item) => item.locationId === t.location)).toBe(true);
      const other = await listOrders(t.db, t.otherLead, { clientId, limit: 100 });
      expect(other.items.map((item) => item.locationId)).toEqual([t.otherLocation]);
    });

    it("виробництво й водій список замовлень з картки не отримують", async () => {
      for (const role of ["production", "driver"] as const) {
        await expect(listClientOrders(t.db, t.users[role], clientId)).rejects.toThrow(
          ForbiddenError,
        );
      }
    });
  });

  describe("кілограми по місяцях за 12 місяців", () => {
    it("12 місяців від грудня 2025 до листопада 2026, порожні з нулем", async () => {
      const months = await listClientMonthlyKg(t.db, t.users.owner, clientId, TODAY);
      expect(months).toHaveLength(CLIENT_MONTHS);
      expect(months[0]!.month).toBe("2025-12");
      expect(months.at(-1)!.month).toBe("2026-11");
      expect(months.find((m) => m.month === "2026-03")!.kg).toBe(0);
    });

    it("рахує лише підтверджені й далі, без чернеток, скасованих і видалених", async () => {
      const byMonth = Object.fromEntries(
        (await listClientMonthlyKg(t.db, t.users.owner, clientId, TODAY)).map((m) => [
          m.month,
          m.kg,
        ]),
      );
      expect(byMonth["2026-11"]).toBe(250);
      expect(byMonth["2026-10"]).toBe(20);
      expect(byMonth["2026-09"]).toBe(40);
      expect(byMonth["2025-12"]).toBe(3);
    });

    it("старший локації бачить кг лише своєї локації", async () => {
      const months = await listClientMonthlyKg(t.db, t.users.location_lead, clientId, TODAY);
      expect(months.find((m) => m.month === "2026-09")!.kg).toBe(0);
      expect(months.find((m) => m.month === "2026-11")!.kg).toBe(250);
      const other = await listClientMonthlyKg(t.db, t.otherLead, clientId, TODAY);
      expect(other.find((m) => m.month === "2026-09")!.kg).toBe(40);
      expect(other.find((m) => m.month === "2026-11")!.kg).toBe(0);
    });

    it("некоректний клієнт і роль без доступу відхиляються", async () => {
      await expect(listClientMonthlyKg(t.db, t.users.owner, "x", TODAY)).rejects.toThrow();
      await expect(listClientMonthlyKg(t.db, t.users.driver, clientId, TODAY)).rejects.toThrow(
        ForbiddenError,
      );
    });
  });
});
