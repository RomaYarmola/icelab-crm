import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  bankAccounts,
  orders,
  orderStatusHistory,
  paymentMatches,
  payments,
  shipments,
} from "@/db/schema";
import { listCashDay, recordCashEntry } from "@/server/cash";
import { runMonobankSync } from "@/server/monobank/sync";
import { changeOrderPrice, transitionOrder } from "@/server/order-status";
import { deleteDraftOrder, updateOrder } from "@/server/orders";
import { listDebts } from "@/server/payment-views";
import { namesMatch } from "@/server/payment-rules";
import { matchNewPayments, matchPaymentManually, unmatchPayment } from "@/server/payments";
import { commitStatementImport, previewStatementImport } from "@/server/statement-import";
import { todayIso } from "@/utils/isoDate";
import { type OrderTestContext, setupOrderTests } from "./order-helpers";

const DAY = "23.11.2026";
const NOON = new Date("2026-11-23T10:00:00Z");

describe("оплати не губляться й не подвоюються", () => {
  let t: OrderTestContext;
  let accountId: string;
  let seq = 0;
  beforeAll(async () => {
    t = await setupOrderTests();
    const [account] = await t.db
      .insert(bankAccounts)
      .values({ accountId: "fop-1", label: "ФОП" })
      .returning();
    accountId = account!.id;
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });
  beforeEach(async () => {
    await t.db.delete(paymentMatches);
    await t.db.delete(payments);
    await t.db.update(orders).set({ deletedAt: new Date() });
    await t.db.update(bankAccounts).set({ lastSyncedAt: null, lastStatementTo: null });
  });

  const row = async (id: string) => (await t.db.select().from(orders).where(eq(orders.id, id)))[0]!;
  const payRow = async (id: string) =>
    (await t.db.select().from(payments).where(eq(payments.id, id)))[0]!;
  const pay = async (over: Partial<typeof payments.$inferInsert> = {}) =>
    (
      await t.db
        .insert(payments)
        .values({
          bankAccountId: accountId,
          externalId: `op-${++seq}`,
          occurredAt: new Date(),
          amount: "2250.00",
          counterName: "Кафе Тест",
          ...over,
        })
        .returning()
    )[0]!.id;
  const confirmed = async (over: Parameters<OrderTestContext["create"]>[0] = {}) => {
    const { id } = await t.create({ orderDate: todayIso(), ...over });
    await transitionOrder(t.db, t.users.owner, id, "confirmed");
    return id;
  };
  const ship = async (id: string) => {
    await transitionOrder(t.db, t.users.owner, id, "packed");
    await transitionOrder(t.db, t.users.owner, id, "shipped");
  };
  const csv = (...rows: string[]) => ({
    name: "v.csv",
    bytes: new TextEncoder().encode(`Дата;Опис;Сума\n${rows.join("\n")}\n`),
  });
  const importFile = async (file: ReturnType<typeof csv>) => {
    const { mapping } = await previewStatementImport(t.db, t.users.owner, file);
    return commitStatementImport(t.db, t.users.owner, file, mapping);
  };
  const sync = (...items: { id: string; at: Date; description?: string }[]) =>
    runMonobankSync(t.db, {
      now: new Date(NOON.getTime() + 3_600_000),
      info: async () => ({ accounts: [{ id: "fop-1", type: "fop", currencyCode: 980 }] }),
      statement: async () =>
        items.map((item) => ({
          id: item.id,
          time: item.at.getTime() / 1000,
          amount: 225000,
          currencyCode: 980,
          description: item.description ?? "Від: Кафе Тест",
        })),
    });

  it("скасоване людиною зіставлення саме не повертається, а вручну можна", async () => {
    const id = await confirmed();
    const payment = await pay();
    await matchNewPayments(t.db);
    expect((await payRow(payment)).matchStatus).toBe("auto");
    await unmatchPayment(t.db, t.users.owner, payment, "Платіж іншого клієнта");
    expect(await matchNewPayments(t.db)).toMatchObject({ matched: 0 });
    expect((await payRow(payment)).matchStatus).toBe("unmatched");
    await matchPaymentManually(t.db, t.users.owner, payment, [{ orderId: id, amount: "2250" }]);
    expect((await payRow(payment)).matchStatus).toBe("manual");
  });

  it("платіж із файла з часом: API дописує номер банку, а не другий платіж", async () => {
    await importFile(csv(`${DAY} 12:00;Від: Кафе Тест;2250,00`));
    expect(await sync({ id: "api-1", at: NOON })).toMatchObject({ inserted: 0 });
    const rows = await t.db.select().from(payments);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ externalId: "api-1", importedVia: "file" });
    // Повторна виписка й повторний файл теж нічого не додають.
    await t.db.update(bankAccounts).set({ lastSyncedAt: null });
    await sync({ id: "api-1", at: NOON });
    expect(await importFile(csv(`${DAY} 12:00;Від: Кафе Тест;2250,00`))).toMatchObject({
      inserted: 0,
    });
    expect(await t.db.select().from(payments)).toHaveLength(1);
  });

  it("файл лише з датами: дві однакові суми за день лишаються двома платежами", async () => {
    await importFile(csv(`${DAY};Від: Кафе Тест;2250,00`, `${DAY};Від: Інший;2250,00`));
    await sync(
      { id: "a", at: NOON, description: "Від: Інший" },
      { id: "b", at: new Date(NOON.getTime() + 600_000) },
      { id: "c", at: new Date(NOON.getTime() + 1_200_000) },
    );
    const rows = await t.db.select().from(payments);
    expect(rows).toHaveLength(3);
    expect(rows.find((item) => item.externalId === "a")!.description).toBe("Від: Інший");
  });

  it("файл лише з датами після API: дублі відсіяно, нове додано", async () => {
    await pay({ occurredAt: NOON });
    const file = csv(`${DAY};Від: Кафе Тест;2250,00`, `${DAY};Від: Кафе Тест;2250,00`);
    expect(await previewStatementImport(t.db, t.users.owner, file)).toMatchObject({
      duplicates: 1,
      fresh: 1,
    });
    // Інший день із тією самою сумою не дубль.
    expect(
      await previewStatementImport(t.db, t.users.owner, csv("24.11.2026;Від: Кафе Тест;2250,00")),
    ).toMatchObject({ duplicates: 0 });
  });

  it("назви збігаються лише цілими словами", () => {
    expect(namesMatch("Романенко Ольга Петрівна", "Роман")).toBe(false);
    expect(namesMatch("Ганна Петренко", "Анна")).toBe(false);
    expect(namesMatch("ФОП Кафе Тест Київ", "Кафе Тест")).toBe(true);
  });

  it("ФОП → готівка після передплати: готівкою просимо лише решту", async () => {
    const id = await confirmed();
    const payment = await pay({ amount: "2000.00" });
    await matchPaymentManually(t.db, t.users.owner, payment, [{ orderId: id, amount: "2000" }]);
    await updateOrder(t.db, t.users.manager, id, { paymentKind: "cash" });
    const view = async () =>
      (await listCashDay(t.db, t.users.owner, { date: todayIso() })).orders.find(
        (order) => order.id === id,
      )!;
    expect(await view()).toMatchObject({
      amountDue: "250.00",
      receivedSum: "0.00",
      remainingSum: "250.00",
    });
    await expect(
      recordCashEntry(t.db, t.users.owner, { orderId: id, amount: "300" }),
    ).rejects.toThrow("залишок");
    await recordCashEntry(t.db, t.users.owner, { orderId: id, amount: "250" });
    expect(await view()).toMatchObject({ remainingSum: "0.00", isPaid: true });
    await ship(id);
    expect(["paid", "closed"]).toContain((await row(id)).status);
  });

  it("готівка → ФОП: оплачене готівкою стає «Оплачено», платіж удруге не лягає", async () => {
    const id = await confirmed({ paymentKind: "cash" });
    await recordCashEntry(t.db, t.users.owner, { orderId: id, amount: "2250" });
    await updateOrder(t.db, t.users.manager, id, { paymentKind: "fop" });
    const payment = await pay({ comment: `Замовлення №${(await row(id)).number}` });
    await matchNewPayments(t.db);
    expect((await payRow(payment)).matchStatus).toBe("unmatched");
    await ship(id);
    expect(["paid", "closed"]).toContain((await row(id)).status);
  });

  describe("зміна ціни після оплати (D417)", () => {
    const paid = async (over: Parameters<OrderTestContext["create"]>[0] = {}) => {
      const id = await confirmed(over);
      await ship(id);
      await pay();
      await matchNewPayments(t.db);
      if ((await row(id)).status === "closed")
        await transitionOrder(t.db, t.users.owner, id, "paid", { note: "виправити ціну" });
      return id;
    };
    const price = (id: string, pricePerKg: string) =>
      changeOrderPrice(t.db, t.users.owner, id, { pricePerKg, note: "помилка в ціні" });

    it("ціну підняли: замовлення знову відправлене, а недоплата в боргах", async () => {
      const id = await paid();
      await price(id, "100");
      expect(await row(id)).toMatchObject({ status: "shipped", paidAt: null, total: "3000.00" });
      const debts = await listDebts(t.db, t.users.owner, new Date(Date.now() + 3 * 86_400_000));
      expect(debts.map((debt) => debt.total)).toEqual(["750.00"]);
      const history = await t.db
        .select()
        .from(orderStatusHistory)
        .where(eq(orderStatusHistory.orderId, id));
      expect(history.map((entry) => entry.note)).toContain(
        "Знято «Оплачено»: після зміни ціни отримано менше за суму замовлення",
      );
    });

    it("ціну знизили: отримане вже покриває суму, замовлення оплачене", async () => {
      const id = await confirmed();
      await ship(id);
      const payment = await pay({ amount: "1800.00" });
      await matchPaymentManually(t.db, t.users.owner, payment, [{ orderId: id, amount: "1800" }]);
      expect((await row(id)).status).toBe("shipped");
      await price(id, "60");
      expect(["paid", "closed"]).toContain((await row(id)).status);
    });

    it("«Оплачено», поставлене вручну без записаних грошей, зміна ціни не знімає", async () => {
      const id = await confirmed();
      await ship(id);
      await transitionOrder(t.db, t.users.owner, id, "paid", { note: "сплатили інакше" });
      if ((await row(id)).status === "closed")
        await transitionOrder(t.db, t.users.owner, id, "paid", { note: "виправити ціну" });
      await price(id, "100");
      expect((await row(id)).status).toBe("paid");
    });

    it("самовивіз, оплачений із «Запаковано», повертається в «Запаковано»", async () => {
      const id = await confirmed({ paymentKind: "cash", deliveryMethod: "pickup" });
      await recordCashEntry(t.db, t.users.owner, { orderId: id, amount: "2250" });
      await transitionOrder(t.db, t.users.owner, id, "packed");
      if ((await row(id)).status === "closed")
        await transitionOrder(t.db, t.users.owner, id, "paid", { note: "виправити ціну" });
      await price(id, "100");
      expect(await row(id)).toMatchObject({ status: "packed", paidAt: null });
    });
  });

  describe("чернетку з грошима чи ТТН не видалити (D418)", () => {
    const backToDraft = (id: string) =>
      transitionOrder(t.db, t.users.owner, id, "draft", { note: "помилка" });

    it("прийнятий платіж", async () => {
      const id = await confirmed();
      await pay();
      await matchNewPayments(t.db);
      await backToDraft(id);
      await expect(deleteDraftOrder(t.db, t.users.manager, id)).rejects.toThrow("прийнято гроші");
      expect((await row(id)).deletedAt).toBeNull();
    });

    it("прийнята готівка", async () => {
      const id = await confirmed({ paymentKind: "cash" });
      await recordCashEntry(t.db, t.users.owner, { orderId: id, amount: "1000" });
      await backToDraft(id);
      await expect(deleteDraftOrder(t.db, t.users.manager, id)).rejects.toThrow("прийнято гроші");
    });

    it("створена ТТН; невдала спроба не заважає", async () => {
      const id = await confirmed();
      await backToDraft(id);
      await t.db.insert(shipments).values({
        orderId: id,
        locationId: t.location,
        npRef: "ref-1",
        ttnNumber: "20450000000001",
        status: "created",
      });
      await expect(deleteDraftOrder(t.db, t.users.owner, id)).rejects.toThrow("видаліть");
      await t.db
        .update(shipments)
        .set({ npRef: null, ttnNumber: null, status: "error" })
        .where(eq(shipments.orderId, id));
      await deleteDraftOrder(t.db, t.users.owner, id);
      expect((await row(id)).deletedAt).not.toBeNull();
    });
  });
});
