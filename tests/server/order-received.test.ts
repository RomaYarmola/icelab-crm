import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { bankAccounts, cashEntries, orders, paymentMatches, payments, settings } from "@/db/schema";
import { recordCashEntry, reverseCashEntry } from "@/server/cash";
import { CASH_TOLERANCE_KEY } from "@/server/cash-settlement";
import { listClientOrders } from "@/server/client-orders";
import { findForbiddenFields } from "@/server/dto";
import type { AppUser } from "@/server/guards";
import { transitionOrder } from "@/server/order-status";
import { getOrder, listOrders } from "@/server/orders";
import { matchPaymentManually } from "@/server/payments";
import { listProductionQueue } from "@/server/production";
import { type OrderTestContext, setupOrderTests, textWithoutIds } from "./order-helpers";

describe("гроші вже є, а замовлення ще не «Оплачено» (D295)", () => {
  let t: OrderTestContext;
  let accountId: string;
  let seq = 0;

  beforeAll(async () => {
    t = await setupOrderTests();
    const [account] = await t.db
      .insert(bankAccounts)
      .values({ accountId: "fop-received", label: "ФОП" })
      .returning({ id: bankAccounts.id });
    accountId = account!.id;
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });
  beforeEach(async () => {
    // Замовлення з минулих тестів не повинні потрапляти в список.
    await t.db.update(orders).set({ deletedAt: new Date() });
    await t.db.delete(settings).where(eq(settings.key, CASH_TOLERANCE_KEY));
  });

  /** Замовлення на 30 кг по 75 ₴ (2 250 ₴), підтверджене. */
  const confirmed = async (paymentKind: "fop" | "company" | "cash" = "fop") => {
    const { id } = await t.create({ paymentKind });
    await transitionOrder(t.db, t.users.owner, id, "confirmed");
    return id;
  };

  const bankPay = async (orderId: string, amount: string) => {
    seq += 1;
    const [payment] = await t.db
      .insert(payments)
      .values({
        bankAccountId: accountId,
        externalId: `received-${seq}`,
        occurredAt: new Date(),
        amount,
        counterName: "Тестовий платник",
        comment: "Тестове призначення",
      })
      .returning({ id: payments.id });
    await matchPaymentManually(t.db, t.users.owner, payment!.id, [{ orderId, amount }]);
  };

  const cashPay = async (orderId: string, amount: string) =>
    recordCashEntry(t.db, t.users.owner, { orderId, amount });

  const listed = async (id: string, actor: AppUser = t.users.owner) =>
    (await listOrders(t.db, actor)).items.find((item) => item.id === id)!;
  const card = async (id: string, actor: AppUser = t.users.owner) =>
    (await getOrder(t.db, actor, id))!;
  const row = async (id: string) => (await t.db.select().from(orders).where(eq(orders.id, id)))[0]!;

  it("передоплата з банку на всю суму: видно в списку й на картці, статус і paid_at не міняються", async () => {
    const id = await confirmed();
    await bankPay(id, "2250");

    const expected = { amount: "2250.00", full: true };
    expect((await listed(id)).moneyReceived).toEqual(expected);
    expect((await card(id)).moneyReceived).toEqual(expected);
    const clientPage = await listClientOrders(t.db, t.users.manager, t.client.id);
    expect(clientPage.items.find((item) => item.id === id)!.moneyReceived).toEqual(expected);
    expect(await row(id)).toMatchObject({ status: "confirmed", paidAt: null });
  });

  it("часткові банківські платежі складаються, без платника й призначення", async () => {
    const id = await confirmed("company");
    await bankPay(id, "500");
    await bankPay(id, "250.50");

    const item = await listed(id);
    expect(item.moneyReceived).toEqual({ amount: "750.50", full: false });
    expect(JSON.stringify([item, await card(id)])).not.toMatch(/Тестовий платник|Тестове приз/);
  });

  it("готівка: сторнований запис не рахується", async () => {
    const id = await confirmed("cash");
    await cashPay(id, "1000");
    await cashPay(id, "300");
    const [wrong] = await t.db.select().from(cashEntries).where(eq(cashEntries.amount, "300.00"));
    await reverseCashEntry(t.db, t.users.owner, wrong!.id, "Помилка");

    expect((await listed(id)).moneyReceived).toEqual({ amount: "1000.00", full: false });
    await cashPay(id, "1250");
    expect((await listed(id)).moneyReceived).toEqual({ amount: "2250.00", full: true });
    expect((await row(id)).status).toBe("confirmed");
  });

  it("банк і готівка разом, коли спосіб оплати змінили", async () => {
    const id = await confirmed("fop");
    await bankPay(id, "2000");
    await t.db.update(orders).set({ paymentKind: "cash" }).where(eq(orders.id, id));
    await t.db.insert(cashEntries).values({
      orderId: id,
      locationId: t.location,
      amount: "250.00",
      receivedOn: "2026-11-13",
      enteredBy: t.users.owner.id,
      enteredVia: "web",
    });

    expect((await listed(id)).moneyReceived).toEqual({ amount: "2250.00", full: true });
  });

  it("недостача в межах допуску це вся сума, як і для «Оплачено»", async () => {
    await t.db.insert(settings).values({ key: CASH_TOLERANCE_KEY, value: 5 });
    const id = await confirmed();
    await bankPay(id, "2247");

    expect((await listed(id)).moneyReceived).toEqual({ amount: "2247.00", full: true });
  });

  it("без грошей і після «Оплачено» чи «Закрито» позначки немає", async () => {
    const empty = await confirmed();
    expect(await listed(empty)).not.toHaveProperty("moneyReceived");
    expect(await card(empty)).not.toHaveProperty("moneyReceived");

    const id = await confirmed();
    await bankPay(id, "2250");
    for (const step of ["packed"] as const) {
      await transitionOrder(t.db, t.users.location_lead, id, step);
    }
    await transitionOrder(t.db, t.users.owner, id, "shipped");
    // Після відправлення оплачене й без боргу по боксах закривається само.
    expect((await row(id)).status).toBe("closed");
    expect(await listed(id)).not.toHaveProperty("moneyReceived");
    expect(await card(id)).not.toHaveProperty("moneyReceived");

    await t.db.update(orders).set({ status: "paid", closedAt: null }).where(eq(orders.id, id));
    expect(await listed(id)).not.toHaveProperty("moneyReceived");
  });

  it("суми бачать лише власник, менеджер, бухгалтер; старший локації лише стан", async () => {
    const id = await confirmed();
    await bankPay(id, "500");

    for (const role of ["owner", "manager", "accountant"] as const) {
      expect((await listed(id, t.users[role])).moneyReceived, role).toBeDefined();
      expect((await card(id, t.users[role])).moneyReceived, role).toBeDefined();
    }
    const lead = t.users.location_lead;
    const item = await listed(id, lead);
    const view = await card(id, lead);
    expect(item).not.toHaveProperty("moneyReceived");
    expect(view).not.toHaveProperty("moneyReceived");
    expect(findForbiddenFields([item, view], "location_lead")).toEqual([]);
    expect(item.payMark).toEqual({ state: "partial", kind: "fop" });
    expect(view.payMark).toEqual({ state: "partial", kind: "fop" });
    expect(await listed(id)).not.toHaveProperty("payMark");
  });

  it("старший локації: не оплачено, частково й оплачено; сума лише для готівки (D377)", async () => {
    const lead = t.users.location_lead;
    const mark = async (id: string) => {
      const inList = (await listed(id, lead)).payMark;
      expect((await card(id, lead)).payMark).toEqual(inList);
      return inList;
    };

    const fop = await confirmed("fop");
    expect(await mark(fop)).toEqual({ state: "unpaid", kind: "fop" });
    await bankPay(fop, "2250");
    expect(await mark(fop)).toEqual({ state: "paid", kind: "fop" });

    const cash = await confirmed("cash");
    expect(await mark(cash)).toEqual({ state: "unpaid", kind: "cash", cashDue: "2250.00" });
    await cashPay(cash, "1000");
    expect(await mark(cash)).toEqual({ state: "partial", kind: "cash", cashDue: "1250.00" });

    const { id: draft } = await t.create({ paymentKind: "fop" });
    expect(await mark(draft)).toBeUndefined();
    await t.db.update(orders).set({ status: "paid" }).where(eq(orders.id, fop));
    expect(await mark(fop)).toBeUndefined();
  });

  it("старший у Львові: оплата лише для самовивозу з ФОП чи готівкою (D454)", async () => {
    const kyiv: AppUser = { ...t.users.location_lead, locationCode: "kyiv" };
    const lviv: AppUser = { ...t.users.location_lead, locationCode: "lviv" };
    const production: AppUser = { ...t.users.production, locationCode: "lviv" };
    const order = async (
      deliveryMethod: "pickup" | "our_delivery" | "np",
      paymentKind: "fop" | "company" | "cash" | "unknown",
    ) => {
      const id = await confirmed();
      await t.db.update(orders).set({ deliveryMethod, paymentKind }).where(eq(orders.id, id));
      return id;
    };
    const settled = async (id: string, actor: AppUser) =>
      (await listProductionQueue(t.db, actor, { date: (await row(id)).orderDate })).cards.find(
        (entry) => entry.id === id,
      )!.settled;

    for (const kind of ["fop", "cash"] as const) {
      const id = await order("pickup", kind);
      expect((await listed(id, lviv)).payMark, kind).toMatchObject({ state: "unpaid", kind });
      expect((await card(id, lviv)).payMark, kind).toMatchObject({ state: "unpaid", kind });
      await (kind === "cash" ? cashPay : bankPay)(id, "2250");
      expect(await settled(id, lviv), kind).toBe("full");
    }
    for (const [method, kind] of [
      ["pickup", "company"],
      ["pickup", "unknown"],
      ["np", "fop"],
      ["np", "company"],
      ["our_delivery", "cash"],
    ] as const) {
      const id = await order(method, kind);
      // Гроші вносимо, поки оплата на ФОП, а спосіб міняємо після: так перевіряємо лише показ.
      await t.db.update(orders).set({ paymentKind: "fop" }).where(eq(orders.id, id));
      await bankPay(id, "2250");
      await t.db.update(orders).set({ paymentKind: kind }).where(eq(orders.id, id));
      const label = `${method} ${kind}`;
      expect(await listed(id, lviv), label).not.toHaveProperty("payMark");
      expect(await card(id, lviv), label).not.toHaveProperty("payMark");
      expect(await settled(id, lviv), label).toBeNull();
      expect((await listed(id, kyiv)).payMark, label).toMatchObject({ state: "paid" });
      expect(await settled(id, kyiv), label).toBe("full");
      expect(await settled(id, production), label).toBe("full");
    }
  });

  it("екран цеху: лише «є / частково / немає», без сум (D377)", async () => {
    const full = await confirmed("fop");
    await bankPay(full, "2250");
    const part = await confirmed("cash");
    await cashPay(part, "1000");
    const none = await confirmed("company");
    const date = (await row(full)).orderDate;

    const queue = await listProductionQueue(t.db, t.users.production, { date });
    const settled = new Map(queue.cards.map((entry) => [entry.id, entry.settled]));
    expect([settled.get(full), settled.get(part), settled.get(none)]).toEqual([
      "full",
      "partial",
      null,
    ]);
    expect(textWithoutIds(queue)).not.toMatch(/2250|1000|1250|price|amount|total|cash|payment/i);
  });

  it("кількість запитів списку не росте з кількістю замовлень із грошима", async () => {
    for (let index = 0; index < 4; index += 1) await bankPay(await confirmed(), "100");

    const select = vi.spyOn(t.db, "select");
    const one = await listOrders(t.db, t.users.owner, { limit: 1 });
    const forOne = select.mock.calls.length;
    select.mockClear();
    const all = await listOrders(t.db, t.users.owner);
    const forAll = select.mock.calls.length;
    select.mockRestore();

    expect(one.items).toHaveLength(1);
    expect(all.items.filter((item) => item.moneyReceived)).toHaveLength(4);
    expect(forAll).toBe(forOne);
    expect(await t.db.select().from(paymentMatches)).not.toHaveLength(0);
  });
});
