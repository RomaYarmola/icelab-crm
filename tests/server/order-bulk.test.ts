import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { orders } from "@/db/schema";
import { ValidationError } from "@/server/errors";
import { BULK_MAX, transitionOrders } from "@/server/order-bulk";
import { type OrderTestContext, setupOrderTests } from "./order-helpers";

describe("групова зміна статусу (D299)", () => {
  let t: OrderTestContext;

  beforeAll(async () => {
    t = await setupOrderTests();
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });

  const draft = async (overrides: Parameters<typeof t.create>[0] = {}) =>
    (await t.create(overrides)).id;
  const statusOf = async (id: string) =>
    (await t.db.select().from(orders).where(eq(orders.id, id)))[0]!.status;

  it("менеджер підтверджує кілька чернеток одразу", async () => {
    const ids = [await draft(), await draft(), await draft()];
    const result = await transitionOrders(t.db, t.users.manager, { ids, to: "confirmed" });
    expect(result.failed).toEqual([]);
    expect(result.done).toEqual(ids.map((id) => ({ id, status: "confirmed" })));
    for (const id of ids) expect(await statusOf(id)).toBe("confirmed");
  });

  it("власник передає підтверджені у виробництво; одне замовлення не з того статусу не заважає", async () => {
    const confirmed = [await draft(), await draft()];
    await transitionOrders(t.db, t.users.manager, { ids: confirmed, to: "confirmed" });
    const stillDraft = await draft();

    const result = await transitionOrders(t.db, t.users.owner, {
      ids: [confirmed[0]!, stillDraft, confirmed[1]!],
      to: "in_production",
    });

    expect(result.done.map((item) => item.id)).toEqual(confirmed);
    expect(result.failed).toEqual([{ id: stillDraft, message: "Цей перехід недоступний." }]);
    expect(await statusOf(stillDraft)).toBe("draft");
    for (const id of confirmed) expect(await statusOf(id)).toBe("in_production");
  });

  it("помилка одного замовлення (немає способу оплати) не зупиняє решту й пояснена", async () => {
    const ok = await draft();
    const noPayment = await draft({ paymentKind: "unknown" });
    const alsoOk = await draft();

    const result = await transitionOrders(t.db, t.users.manager, {
      ids: [ok, noPayment, alsoOk],
      to: "confirmed",
    });

    expect(result.done.map((item) => item.id)).toEqual([ok, alsoOk]);
    expect(result.failed).toHaveLength(1);
    expect(result.failed[0]).toMatchObject({ id: noPayment });
    expect(result.failed[0]!.message).toContain("спосіб оплати");
    expect(await statusOf(noPayment)).toBe("draft");
  });

  it("роль без права на цей крок отримує відмову по кожному замовленню, а не помилку виклику", async () => {
    const id = await draft();
    await transitionOrders(t.db, t.users.manager, { ids: [id], to: "confirmed" });
    // За ТЗ 5.1 менеджер у виробництво не передає.
    const result = await transitionOrders(t.db, t.users.manager, {
      ids: [id],
      to: "in_production",
    });
    expect(result.done).toEqual([]);
    expect(result.failed).toEqual([{ id, message: "Ця роль не може виконати цей перехід." }]);
    expect(await statusOf(id)).toBe("confirmed");
  });

  it("старший локації змінює лише замовлення своєї локації", async () => {
    const own = await draft();
    const foreign = await draft({ locationId: t.otherLocation });
    await transitionOrders(t.db, t.users.manager, { ids: [own, foreign], to: "confirmed" });

    const result = await transitionOrders(t.db, t.users.location_lead, {
      ids: [own, foreign],
      to: "in_production",
    });

    expect(result.done.map((item) => item.id)).toEqual([own]);
    expect(result.failed.map((item) => item.id)).toEqual([foreign]);
    expect(await statusOf(foreign)).toBe("confirmed");
  });

  it("неіснуюче замовлення це відмова по ньому, решта проходить", async () => {
    const id = await draft();
    const missing = "00000000-0000-4000-8000-000000000000";
    const result = await transitionOrders(t.db, t.users.manager, {
      ids: [missing, id],
      to: "confirmed",
    });
    expect(result.failed).toEqual([{ id: missing, message: "Замовлення не знайдено." }]);
    expect(result.done).toEqual([{ id, status: "confirmed" }]);
  });

  it("повтори в списку ігноруються: замовлення змінюється один раз", async () => {
    const id = await draft();
    const result = await transitionOrders(t.db, t.users.manager, {
      ids: [id, id],
      to: "confirmed",
    });
    expect(result.done).toEqual([{ id, status: "confirmed" }]);
    expect(result.failed).toEqual([]);
  });

  it("групою не скасувати, не повернути назад і не поставити «Оплачено»", async () => {
    const id = await draft();
    for (const to of ["cancelled", "draft", "paid", "closed", "нісенітниця"]) {
      await expect(transitionOrders(t.db, t.users.owner, { ids: [id], to })).rejects.toThrow(
        ValidationError,
      );
    }
    expect(await statusOf(id)).toBe("draft");
  });

  it("порожній вибір, чужий формат і забагато замовлень відхиляються до будь-яких змін", async () => {
    await expect(
      transitionOrders(t.db, t.users.owner, { ids: [], to: "confirmed" }),
    ).rejects.toThrow("Оберіть хоча б одне замовлення.");
    await expect(
      transitionOrders(t.db, t.users.owner, { ids: ["abc"], to: "confirmed" }),
    ).rejects.toThrow(ValidationError);
    const tooMany = Array.from(
      { length: BULK_MAX + 1 },
      (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    );
    await expect(
      transitionOrders(t.db, t.users.owner, { ids: tooMany, to: "confirmed" }),
    ).rejects.toThrow("не більше");
  });
});
