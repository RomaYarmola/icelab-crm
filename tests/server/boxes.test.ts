import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boxEvents, boxes, boxTypes, locations, orders } from "@/db/schema";
import { listAuditEntries } from "@/server/audit";
import {
  createBoxes,
  daysAtClient,
  getBoxByCode,
  countIssuedBoxes,
  listBoxes,
  listBoxIssueOrders,
  listOrderBoxes,
  processBoxEvents,
  sellBoxToOrder,
  listBoxTypeOptions,
  markLabelsPrinted,
  recordBoxEvent,
} from "@/server/boxes";
import { listBoxDebts } from "@/server/box-debts";
import { updateOrder } from "@/server/orders";
import { ValidationError } from "@/server/errors";
import { ForbiddenError } from "@/server/guards";
import { listProductionQueue } from "@/server/production";
import { orderItems } from "@/db/schema";
import { transitionOrder } from "@/server/order-status";
import { USER_ROLES } from "@/server/permissions";
import { makeClient } from "../db/helpers";
import { type OrderTestContext, setupOrderTests } from "./order-helpers";

describe("бокси: створення, події, закриття замовлення (B9, D104–D109)", () => {
  let t: OrderTestContext;
  let typeId: string;
  let otherType: string;
  let clientOwnedType: string;
  let otherLocationLead: typeof t.otherLead;

  const kyiv = () => t.location;
  const lead = () => t.users.location_lead;
  const owner = () => t.users.owner;
  const row = async (code: string) =>
    (await t.db.select().from(boxes).where(eq(boxes.code, code)))[0]!;
  const eventsOf = async (code: string) =>
    t.db
      .select()
      .from(boxEvents)
      .where(eq(boxEvents.boxId, (await row(code)).id));

  /** Замовлення «У виробництві» у локації старшого. */
  const orderInProduction = async (overrides: Parameters<typeof t.create>[0] = {}) => {
    const created = await t.create({ orderDate: "2034-01-10", ...overrides });
    await transitionOrder(t.db, t.users.owner, created.id, "confirmed");
    return created.id;
  };
  const batch = async (count = 3, actor = owner(), locationId = kyiv()) =>
    (await createBoxes(t.db, actor, { boxTypeId: typeId, locationId, count })).codes;

  beforeAll(async () => {
    t = await setupOrderTests();
    const types = await t.db.select().from(boxTypes);
    typeId = types.find((x) => !x.isClientOwned)!.id;
    otherType = types.filter((x) => !x.isClientOwned)[1]!.id;
    clientOwnedType = types.find((x) => x.isClientOwned)!.id;
    otherLocationLead = t.otherLead;
    await t.db.update(locations).set({ boxPrefix: "T" }).where(eq(locations.id, t.location));
    await t.db.update(locations).set({ boxPrefix: "U" }).where(eq(locations.id, t.otherLocation));
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });

  describe("створення партії", () => {
    it("коди без дір, номер продовжується, події «створено» записані", async () => {
      const first = await batch(3);
      expect(first).toEqual(["T-0001", "T-0002", "T-0003"]);
      const second = await batch(2);
      expect(second).toEqual(["T-0004", "T-0005"]);
      expect(await row("T-0004")).toMatchObject({ status: "in_stock", currentClientId: null });
      const events = await eventsOf("T-0001");
      expect(events.map((e) => e.event)).toEqual(["created"]);
      expect(events[0]!.actorId).toBe(owner().id);
    });

    it("в іншої локації свій префікс і свій відлік", async () => {
      const codes = await batch(2, owner(), t.otherLocation);
      expect(codes).toEqual(["U-0001", "U-0002"]);
    });

    it("дві партії одночасно не дають однакових кодів", async () => {
      const [a, b] = await Promise.all([batch(4), batch(4)]);
      const all = [...a, ...b];
      expect(new Set(all).size).toBe(8);
    });

    it("кількість від 1 до 500, тип активний і не «бокс клієнта», у локації є префікс", async () => {
      for (const count of [0, -1, 501, 1.5]) {
        await expect(batch(count), String(count)).rejects.toBeInstanceOf(ValidationError);
      }
      await expect(
        createBoxes(t.db, owner(), { boxTypeId: clientOwnedType, locationId: kyiv(), count: 1 }),
      ).rejects.toThrow(/клієнтів/);
      const [noPrefix] = await t.db
        .insert(locations)
        .values({ code: "nopref", name: "Без префікса" })
        .returning();
      await expect(
        createBoxes(t.db, owner(), { boxTypeId: typeId, locationId: noPrefix!.id, count: 1 }),
      ).rejects.toThrow(/префікс/);
    });

    it("створюють власник і старший локації своєї локації; решта й чужа локація ні", async () => {
      await expect(batch(1, lead())).resolves.toHaveLength(1);
      await expect(batch(1, lead(), t.otherLocation)).rejects.toBeInstanceOf(ForbiddenError);
      for (const role of ["manager", "production", "accountant", "driver"] as const) {
        await expect(batch(1, t.users[role]), role).rejects.toBeInstanceOf(ForbiddenError);
      }
    });

    it("«надруковано»: час і подія, права як у реєстру", async () => {
      const [code] = await batch(1);
      await expect(markLabelsPrinted(t.db, lead(), [code!])).resolves.toEqual({ count: 1 });
      expect((await row(code!)).labelPrintedAt).toBeInstanceOf(Date);
      expect((await eventsOf(code!)).map((e) => e.event)).toContain("label_printed");
      await expect(markLabelsPrinted(t.db, t.users.manager, [code!])).rejects.toBeInstanceOf(
        ForbiddenError,
      );
      await expect(markLabelsPrinted(t.db, owner(), ["X-9999"])).rejects.toThrow(/не знайдено/);
      await expect(markLabelsPrinted(t.db, owner(), [])).rejects.toBeInstanceOf(ValidationError);
    });
  });

  describe("видача й повернення", () => {
    it("видача в замовлення: бокс у клієнта з датою, подія з клієнтом і замовленням (критерій 1 ТЗ)", async () => {
      const [a, b] = await batch(2);
      const orderId = await orderInProduction();
      const r1 = await recordBoxEvent(t.db, lead(), { code: a!, action: "issue", orderId });
      expect(r1).toMatchObject({ code: a, status: "ok", boxStatus: "at_client", duplicate: false });
      await recordBoxEvent(t.db, t.users.production, { code: b!, action: "issue", orderId });
      const box = await row(a!);
      expect(box).toMatchObject({
        status: "at_client",
        currentClientId: t.client.id,
        currentOrderId: orderId,
      });
      expect(box.issuedAt).toBeInstanceOf(Date);
      const issued = (await eventsOf(a!)).find((e) => e.event === "issued")!;
      expect(issued).toMatchObject({ orderId, clientId: t.client.id, actorId: lead().id });
    });

    it("код з адреси QR і малі літери приймаються", async () => {
      const [code] = await batch(1);
      const orderId = await orderInProduction();
      const r = await recordBoxEvent(t.db, lead(), {
        code: `https://crm.example.com/b/${code!.toLowerCase()}`,
        action: "issue",
        orderId,
      });
      expect(r.code).toBe(code);
    });

    it("видають лише до «Підтверджено» чи «Запаковано», і лише у своїй локації", async () => {
      const [code] = await batch(1);
      const draft = (await t.create({ orderDate: "2034-01-11" })).id;
      await expect(
        recordBoxEvent(t.db, owner(), { code: code!, action: "issue", orderId: draft }),
      ).rejects.toThrow(/Підтверджено/);
      const orderId = await orderInProduction();
      await expect(
        recordBoxEvent(t.db, otherLocationLead, { code: code!, action: "issue", orderId }),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(
        recordBoxEvent(t.db, lead(), { code: code!, action: "issue" }),
      ).rejects.toBeInstanceOf(ValidationError);
    });

    it("власник, менеджер, бухгалтер і водій: менеджер, бухгалтер, водій не сканують", async () => {
      const [code] = await batch(1);
      const orderId = await orderInProduction();
      for (const role of USER_ROLES) {
        if (["owner", "location_lead", "production"].includes(role)) continue;
        await expect(
          recordBoxEvent(t.db, t.users[role], { code: code!, action: "issue", orderId }),
          role,
        ).rejects.toBeInstanceOf(ForbiddenError);
      }
    });

    it("той самий бокс у те саме замовлення двічі: помилка; невідомий код: «Бокс не знайдено»", async () => {
      const [code] = await batch(1);
      const orderId = await orderInProduction();
      await recordBoxEvent(t.db, lead(), { code: code!, action: "issue", orderId });
      await expect(
        recordBoxEvent(t.db, lead(), { code: code!, action: "issue", orderId }),
      ).rejects.toThrow("Бокс уже у цьому замовленні.");
      await expect(
        recordBoxEvent(t.db, lead(), { code: "T-9999", action: "return" }),
      ).rejects.toThrow("Бокс не знайдено.");
      await expect(
        recordBoxEvent(t.db, lead(), { code: "сміття", action: "return" }),
      ).rejects.toThrow("Некоректний код бокса.");
    });

    it("бокс іншого клієнта: попередження, повернення від попереднього записане автоматично", async () => {
      const [code] = await batch(1);
      const first = await orderInProduction();
      const other = await t.db
        .insert((await import("@/db/schema")).clients)
        .values({ code: "АА9901", name: "Інший клієнт" })
        .returning();
      const second = await orderInProduction({ clientId: other[0]!.id });
      await recordBoxEvent(t.db, lead(), { code: code!, action: "issue", orderId: first });
      const r = await recordBoxEvent(t.db, lead(), {
        code: code!,
        action: "issue",
        orderId: second,
      });
      expect(r.status).toBe("warning");
      expect(r.message).toContain("іншого клієнта");
      expect(await row(code!)).toMatchObject({
        currentClientId: other[0]!.id,
        currentOrderId: second,
      });
      const events = (await eventsOf(code!)).map((e) => e.event).sort();
      expect(events).toEqual(["created", "issued", "issued", "returned"].sort());
      const returned = (await eventsOf(code!)).find((e) => e.event === "returned")!;
      expect(returned).toMatchObject({ clientId: t.client.id, orderId: first });
    });

    it("повернення: на складі, рядок «Повернено від … був N дн.», повторний скан лише примітка (критерій 2 ТЗ)", async () => {
      const [code] = await batch(1);
      const orderId = await orderInProduction();
      await recordBoxEvent(t.db, lead(), { code: code!, action: "issue", orderId });
      const back = await recordBoxEvent(t.db, lead(), { code: code!, action: "return" });
      expect(back).toMatchObject({ status: "ok", boxStatus: "in_stock" });
      expect(back.message).toBe("Повернено від Кафе Тест, був 0 дн.");
      expect(await row(code!)).toMatchObject({
        status: "in_stock",
        currentClientId: null,
        currentOrderId: null,
      });

      const again = await recordBoxEvent(t.db, lead(), { code: code!, action: "return" });
      expect(again.status).toBe("warning");
      const kinds = (await eventsOf(code!)).map((e) => e.event);
      expect(kinds.filter((k) => k === "returned")).toHaveLength(1);
      expect((await eventsOf(code!)).find((e) => e.event === "note")!.note).toBe("повторний скан");
    });

    it("дні в клієнта рахуються за київськими днями", () => {
      const issued = new Date("2034-01-10T22:30:00Z"); // 11.01 00:30 за Києвом
      expect(daysAtClient(issued, new Date("2034-01-12T10:00:00Z"))).toBe(1);
      expect(daysAtClient(issued, new Date("2034-01-11T10:00:00Z"))).toBe(0);
      expect(daysAtClient(issued, new Date("2034-01-01T10:00:00Z"))).toBe(0);
    });
  });

  describe("повторна відправка без дублів (D112)", () => {
    it("той самий номер скана записується один раз і повертає «уже записано»", async () => {
      const [code] = await batch(1);
      const orderId = await orderInProduction();
      const first = await recordBoxEvent(t.db, lead(), {
        code: code!,
        action: "issue",
        orderId,
        deviceQueueId: "q-1",
      });
      const second = await recordBoxEvent(t.db, lead(), {
        code: code!,
        action: "issue",
        orderId,
        deviceQueueId: "q-1",
      });
      expect(first.duplicate).toBe(false);
      expect(second).toMatchObject({ duplicate: true, code });
      expect((await eventsOf(code!)).filter((e) => e.event === "issued")).toHaveLength(1);
    });

    it("час скана з телефона зберігається, а збитий годинник відхиляється", async () => {
      const [code] = await batch(1);
      const orderId = await orderInProduction();
      const at = new Date(Date.now() - 3600_000).toISOString();
      await recordBoxEvent(t.db, lead(), { code: code!, action: "issue", orderId, occurredAt: at });
      const issued = (await eventsOf(code!)).find((e) => e.event === "issued")!;
      expect(issued.occurredAt.toISOString()).toBe(at);
      expect(issued.recordedAt.getTime()).toBeGreaterThan(issued.occurredAt.getTime());
      const [other] = await batch(1);
      for (const bad of [
        "не час",
        new Date(Date.now() + 3 * 86_400_000).toISOString(),
        "2001-01-01T00:00:00Z",
      ]) {
        await expect(
          recordBoxEvent(t.db, lead(), { code: other!, action: "return", occurredAt: bad }),
          bad,
        ).rejects.toBeInstanceOf(ValidationError);
      }
    });
  });

  describe("скани з офлайн-черги із запізненням (D428, D429)", () => {
    const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

    it("старе повернення не скасовує новішу видачу: лише примітка й попередження", async () => {
      const [code] = await batch(1);
      const first = await orderInProduction();
      const second = await orderInProduction();
      await recordBoxEvent(t.db, lead(), {
        code: code!,
        action: "issue",
        orderId: first,
        occurredAt: ago(300),
      });
      await recordBoxEvent(t.db, lead(), {
        code: code!,
        action: "issue",
        orderId: second,
        occurredAt: ago(30),
      });
      const late = { code: code!, action: "return" as const, occurredAt: ago(60) };
      const [result] = await processBoxEvents(t.db, lead(), [{ ...late, deviceQueueId: "late-1" }]);
      expect(result).toMatchObject({ result: "warning", boxStatus: "at_client" });
      expect(result!.message).toContain("стан не змінено");
      expect(await row(code!)).toMatchObject({ status: "at_client", currentOrderId: second });
      const note = (await eventsOf(code!)).find((e) => e.deviceQueueId === "late-1")!;
      expect(note).toMatchObject({ event: "note" });
      expect(note.note).toContain("Запізнілий скан");

      // Новіший скан діє, а записана примітка йому не заважає.
      const [fresh] = await processBoxEvents(t.db, lead(), [
        { code: code!, action: "return", occurredAt: ago(5) },
      ]);
      expect(fresh!.result).toBe("ok");
      expect((await row(code!)).status).toBe("in_stock");
    });

    it("стара видача не забирає бокс, який уже повернувся на склад; чужа локація й тут заборонена", async () => {
      const [code] = await batch(1);
      const orderId = await orderInProduction();
      await recordBoxEvent(t.db, lead(), { code: code!, action: "return", occurredAt: ago(10) });
      const late = { code: code!, action: "issue" as const, orderId, occurredAt: ago(60) };
      expect((await processBoxEvents(t.db, otherLocationLead, [late]))[0]!.result).toBe("error");
      expect((await processBoxEvents(t.db, lead(), [late]))[0]!.result).toBe("warning");
      expect((await row(code!)).status).toBe("in_stock");
    });

    it("видача, відсканована до відправлення, записується й після «Відправлено» та «Оплачено»", async () => {
      const [a, b, c, d] = await batch(4);
      const orderId = await orderInProduction();
      await transitionOrder(t.db, owner(), orderId, "packed");
      await transitionOrder(t.db, owner(), orderId, "shipped");
      const issue = (code: string, occurredAt?: string) =>
        processBoxEvents(t.db, lead(), [{ code, action: "issue", orderId, occurredAt }]);
      expect((await issue(a!, ago(60)))[0]!.result).toBe("ok");
      expect(await row(a!)).toMatchObject({ status: "at_client", currentOrderId: orderId });
      expect((await issue(b!, new Date().toISOString()))[0]!.result).toBe("error");
      expect((await issue(b!))[0]!.result).toBe("error");
      await transitionOrder(t.db, owner(), orderId, "paid", { note: "готівка" });
      expect((await issue(c!, ago(60)))[0]!.result).toBe("ok");
      await recordBoxEvent(t.db, lead(), { code: a!, action: "return" });
      await recordBoxEvent(t.db, lead(), { code: c!, action: "return" });
      const [closed] = await t.db.select().from(orders).where(eq(orders.id, orderId));
      expect(closed!.status).toBe("closed");
      expect((await issue(d!, ago(60)))[0]!.result).toBe("error");
    });
  });

  it("клієнта замовлення виправили: видані бокси переходять за новим, історія лишається (D430)", async () => {
    const [code, returned] = await batch(2);
    const orderId = await orderInProduction();
    await recordBoxEvent(t.db, lead(), { code: code!, action: "issue", orderId });
    await recordBoxEvent(t.db, lead(), { code: returned!, action: "issue", orderId });
    await recordBoxEvent(t.db, lead(), { code: returned!, action: "return" });
    const right = await makeClient(t.db, { name: "Правильний клієнт" });
    await updateOrder(t.db, t.users.manager, orderId, { clientId: right.id });
    expect(await row(code!)).toMatchObject({ status: "at_client", currentClientId: right.id });
    expect(await row(returned!)).toMatchObject({ status: "in_stock", currentClientId: null });
    const debts = await listBoxDebts(t.db, owner(), { clientId: right.id });
    expect(debts.map((debt) => debt.total)).toEqual([1]);
    const events = await eventsOf(code!);
    expect(events.find((e) => e.event === "issued")!.clientId).toBe(t.client.id);
    expect(events.find((e) => e.event === "note")).toMatchObject({ clientId: right.id, orderId });
    expect(await eventsOf(returned!)).toHaveLength(3);
  });

  describe("закриття замовлення (D109)", () => {
    it("оплачене замовлення з бокс у клієнта не закривається, а повернення останнього закриває", async () => {
      const [a, b] = await batch(2);
      const orderId = await orderInProduction();
      await recordBoxEvent(t.db, lead(), { code: a!, action: "issue", orderId });
      await recordBoxEvent(t.db, lead(), { code: b!, action: "issue", orderId });
      await transitionOrder(t.db, lead(), orderId, "packed");
      await transitionOrder(t.db, lead(), orderId, "shipped");
      await transitionOrder(t.db, owner(), orderId, "paid", { note: "Оплата" });
      expect((await t.db.select().from(orders).where(eq(orders.id, orderId)))[0]!.status).toBe(
        "paid",
      );

      await recordBoxEvent(t.db, lead(), { code: a!, action: "return" });
      expect((await t.db.select().from(orders).where(eq(orders.id, orderId)))[0]!.status).toBe(
        "paid",
      );
      await recordBoxEvent(t.db, lead(), { code: b!, action: "return" });
      const closed = (await t.db.select().from(orders).where(eq(orders.id, orderId)))[0]!;
      expect(closed.status).toBe("closed");
      expect(closed.closedAt).toBeInstanceOf(Date);
    });

    it("замовлення без сканів закривається одразу після оплати, як і раніше", async () => {
      const orderId = await orderInProduction();
      await transitionOrder(t.db, lead(), orderId, "packed");
      await transitionOrder(t.db, lead(), orderId, "shipped");
      await transitionOrder(t.db, owner(), orderId, "paid", { note: "Оплата" });
      expect((await t.db.select().from(orders).where(eq(orders.id, orderId)))[0]!.status).toBe(
        "closed",
      );
    });

    it("продаж бокса знімає борг: оплачене замовлення закривається", async () => {
      const [code] = await batch(1);
      const orderId = await orderInProduction();
      await recordBoxEvent(t.db, lead(), { code: code!, action: "issue", orderId });
      await transitionOrder(t.db, lead(), orderId, "packed");
      await transitionOrder(t.db, lead(), orderId, "shipped");
      await transitionOrder(t.db, owner(), orderId, "paid", { note: "Оплата" });
      await recordBoxEvent(t.db, lead(), { code: code!, action: "sell", orderId });
      expect((await row(code!)).status).toBe("sold");
      expect((await t.db.select().from(orders).where(eq(orders.id, orderId)))[0]!.status).toBe(
        "closed",
      );
    });
  });

  describe("продаж, втрата, знайдено, списання, переміщення", () => {
    it("продаж в інше замовлення закриває й те оплачене, за яким бокс стояв (D442)", async () => {
      const first = await orderInProduction();
      const second = await orderInProduction({ orderDate: "2034-01-11" });
      const [code] = await batch(1);
      await recordBoxEvent(t.db, owner(), { code: code!, action: "issue", orderId: first });
      for (const status of ["packed", "shipped", "paid"] as const) {
        await transitionOrder(t.db, owner(), first, status, { note: "оплатили" });
      }
      await sellBoxToOrder(t.db, owner(), { orderId: second, code: code! });
      const [paid] = await t.db.select().from(orders).where(eq(orders.id, first));
      expect(paid!.status).toBe("closed");
    });

    it("видача не того бокса чи понад потрібне: записується з попередженням (D107, D443)", async () => {
      const issue = async (orderId: string, code: string) =>
        recordBoxEvent(t.db, lead(), { code, action: "issue", orderId });
      const codes = await batch(3);
      const orderId = await orderInProduction({ boxes: [{ boxTypeId: typeId, count: 2 }] });
      expect((await issue(orderId, codes[0]!)).status).toBe("ok");
      expect((await issue(orderId, codes[1]!)).status).toBe("ok");
      expect(await issue(orderId, codes[2]!)).toMatchObject({
        status: "warning",
        boxStatus: "at_client",
        message: expect.stringMatching(/більше, ніж у замовленні: 3 з 2/),
      });

      const [wrong, plain] = await batch(2);
      const other = await orderInProduction({ boxes: [{ boxTypeId: otherType, count: 1 }] });
      expect(await issue(other, wrong!)).toMatchObject({
        status: "warning",
        message: expect.stringMatching(/у замовленні немає/),
      });
      // Тару в замовленні не вказано: порівнювати нема з чим.
      expect((await issue(await orderInProduction(), plain!)).status).toBe("ok");
    });

    it("втрата знімає борг: оплачене замовлення закривається (№3, D109)", async () => {
      const [code] = await batch(1);
      const orderId = await orderInProduction();
      await recordBoxEvent(t.db, lead(), { code: code!, action: "issue", orderId });
      await transitionOrder(t.db, lead(), orderId, "packed");
      await transitionOrder(t.db, lead(), orderId, "shipped");
      await transitionOrder(t.db, owner(), orderId, "paid", { note: "Оплата" });
      await recordBoxEvent(t.db, owner(), { code: code!, action: "lose" });
      expect((await row(code!)).status).toBe("lost");
      expect((await t.db.select().from(orders).where(eq(orders.id, orderId)))[0]!.status).toBe(
        "closed",
      );
    });

    it("продаж: власник і старший локації; проданий бокс більше не видати й не повернути", async () => {
      const [code] = await batch(1);
      const orderId = await orderInProduction();
      await recordBoxEvent(t.db, lead(), { code: code!, action: "sell", orderId });
      expect(await row(code!)).toMatchObject({ status: "sold", currentClientId: null });
      await expect(
        recordBoxEvent(t.db, lead(), { code: code!, action: "issue", orderId }),
      ).rejects.toThrow(/проданий/);
      await expect(
        recordBoxEvent(t.db, lead(), { code: code!, action: "return" }),
      ).rejects.toBeInstanceOf(ValidationError);
      const [other] = await batch(1);
      await expect(
        recordBoxEvent(t.db, t.users.production, { code: other!, action: "sell", orderId }),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });

    it("втрата й списання лише власник; «знайдено» повертає на склад", async () => {
      const [code] = await batch(1);
      const orderId = await orderInProduction();
      await recordBoxEvent(t.db, lead(), { code: code!, action: "issue", orderId });
      await expect(
        recordBoxEvent(t.db, lead(), { code: code!, action: "lose" }),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await recordBoxEvent(t.db, owner(), {
        code: code!,
        action: "lose",
        note: "Клієнт не повертає",
      });
      expect(await row(code!)).toMatchObject({ status: "lost", currentClientId: null });
      await recordBoxEvent(t.db, lead(), { code: code!, action: "find" });
      expect((await row(code!)).status).toBe("in_stock");
      await recordBoxEvent(t.db, owner(), { code: code!, action: "retire", note: "Тріснув" });
      expect(await row(code!)).toMatchObject({ status: "retired", retireReason: "Тріснув" });
      expect((await row(code!)).retiredAt).toBeInstanceOf(Date);
      await expect(
        recordBoxEvent(t.db, owner(), { code: code!, action: "find" }),
      ).rejects.toBeInstanceOf(ValidationError);
    });

    it("переміщення в іншу локацію: власник, лише зі складу, подія «переміщено»", async () => {
      const [code] = await batch(1);
      await expect(
        recordBoxEvent(t.db, lead(), {
          code: code!,
          action: "transfer",
          toLocationId: t.otherLocation,
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(
        recordBoxEvent(t.db, owner(), { code: code!, action: "transfer", toLocationId: kyiv() }),
      ).rejects.toThrow(/уже в цій локації/);
      await recordBoxEvent(t.db, owner(), {
        code: code!,
        action: "transfer",
        toLocationId: t.otherLocation,
      });
      expect((await row(code!)).locationId).toBe(t.otherLocation);
      expect((await eventsOf(code!)).map((e) => e.event)).toContain("transferred");
    });
  });

  describe("картка бокса й журнал змін", () => {
    it("картка з історією: нові події першими, клієнт і номер замовлення, права", async () => {
      const [code] = await batch(1);
      const orderId = await orderInProduction();
      await recordBoxEvent(t.db, lead(), { code: code!, action: "issue", orderId });
      const card = (await getBoxByCode(t.db, lead(), code!))!;
      expect(card).toMatchObject({
        code,
        status: "at_client",
        statusLabel: "У клієнта",
        clientName: "Кафе Тест",
        locationName: expect.any(String),
      });
      expect(card.history.map((h) => h.event)).toEqual(["issued", "created"]);
      expect(card.history[0]).toMatchObject({
        clientName: "Кафе Тест",
        actorName: lead().fullName,
      });
      expect(await getBoxByCode(t.db, lead(), "T-9999")).toBeNull();
      for (const role of ["manager", "accountant", "driver"] as const) {
        await expect(getBoxByCode(t.db, t.users[role], code!), role).rejects.toBeInstanceOf(
          ForbiddenError,
        );
      }
    });

    it("виробництво бачить картки боксів лише своєї локації, старший локації обох (ТЗ 2.2, D259)", async () => {
      const [own] = await batch(1);
      const [foreign] = await batch(1, owner(), t.otherLocation);
      const production = t.users.production;
      expect(await getBoxByCode(t.db, production, own!)).toMatchObject({ code: own });
      // Чужий бокс для виробництва як відсутній: у його історії клієнти й замовлення іншої локації.
      expect(await getBoxByCode(t.db, production, foreign!)).toBeNull();
      expect(await getBoxByCode(t.db, t.otherProduction, foreign!)).toMatchObject({
        code: foreign,
      });
      expect(await getBoxByCode(t.db, t.otherProduction, own!)).toBeNull();
      expect(await getBoxByCode(t.db, lead(), foreign!)).toMatchObject({ code: foreign });
      expect(await getBoxByCode(t.db, owner(), own!)).toMatchObject({ code: own });
    });

    it("власник бачить зміни боксів у журналі словами: «Бокс T-…», розділ «Бокси»", async () => {
      const [code] = await batch(1);
      const orderId = await orderInProduction();
      await recordBoxEvent(t.db, lead(), { code: code!, action: "issue", orderId });
      const page = await listAuditEntries(t.db, owner(), { section: "boxes" });
      const mine = page.items.filter((i) => i.subject === `Бокс ${code}`);
      expect(mine.length).toBeGreaterThanOrEqual(3);
      expect(mine.every((i) => i.sectionLabel === "Бокси")).toBe(true);
      const update = mine.find((i) =>
        i.changes.some((c) => c.label === "Статус" && c.after === "У клієнта"),
      );
      expect(update).toBeDefined();
    });
  });

  describe("реєстр: список і фільтри", () => {
    it("власник бачить усі локації, старший лише свою; нові коди першими", async () => {
      await batch(2);
      await batch(1, owner(), t.otherLocation);
      const all = await listBoxes(t.db, owner(), { limit: 300 });
      expect(new Set(all.items.map((i) => i.locationName)).size).toBeGreaterThan(1);
      const mine = await listBoxes(t.db, lead(), { limit: 300 });
      expect(mine.items.length).toBeGreaterThan(0);
      expect(mine.items.every((i) => i.code.startsWith("T-"))).toBe(true);
      // Усередині локації новіші створені коди йдуть раніше.
      const codes = mine.items.map((i) => i.code);
      expect(codes.indexOf(codes.at(0)!)).toBe(0);
      const one = await listBoxes(t.db, owner(), { locationId: t.otherLocation, limit: 300 });
      // Переміщений бокс зберігає старий код, але стоїть у новій локації.
      expect(new Set(one.items.map((i) => i.locationName)).size).toBe(1);
      expect(one.items.some((i) => i.code.startsWith("U-"))).toBe(true);
    });

    it("фільтри за статусом, типом і кодом; сторінки з «ще»", async () => {
      const [code] = await batch(1);
      const orderId = await orderInProduction();
      await recordBoxEvent(t.db, lead(), { code: code!, action: "issue", orderId });
      const atClient = await listBoxes(t.db, owner(), { status: "at_client", limit: 300 });
      expect(atClient.items.map((i) => i.code)).toContain(code);
      expect(atClient.items.find((i) => i.code === code)).toMatchObject({
        statusLabel: "У клієнта",
        clientName: "Кафе Тест",
      });
      expect((await listBoxes(t.db, owner(), { search: code!.toLowerCase() })).items).toHaveLength(
        1,
      );
      expect((await listBoxes(t.db, owner(), { search: "%" })).items.length).toBeGreaterThan(0);
      expect((await listBoxes(t.db, owner(), { boxTypeId: otherType })).items).toHaveLength(0);
      const page = await listBoxes(t.db, owner(), { limit: 2 });
      expect(page).toMatchObject({ hasMore: true });
      expect(page.items).toHaveLength(2);
    });

    it("реєстр бачать лише власник і старший локації; типи для створення без «боксу клієнта»", async () => {
      for (const role of ["manager", "production", "accountant", "driver"] as const) {
        await expect(listBoxes(t.db, t.users[role]), role).rejects.toBeInstanceOf(ForbiddenError);
      }
      const types = await listBoxTypeOptions(t.db);
      expect(types.map((x) => x.id)).not.toContain(clientOwnedType);
      expect(types.length).toBeGreaterThan(1);
    });
  });

  describe("пакет подій зі сканера (ТЗ §9, D112)", () => {
    it("кожна подія дає ok, warning чи error, помилка однієї не зупиняє решту, порядок відповідей збігається із запитом", async () => {
      const [a, b] = await batch(2);
      const orderId = await orderInProduction();
      const results = await processBoxEvents(t.db, lead(), [
        { code: a!, action: "issue", orderId, deviceQueueId: "p-1" },
        { code: "T-9999", action: "return", deviceQueueId: "p-2" },
        { code: b!, action: "return", deviceQueueId: "p-3" },
      ]);
      expect(results.map((r) => r.result)).toEqual(["ok", "error", "warning"]);
      expect(results.map((r) => r.queueId)).toEqual(["p-1", "p-2", "p-3"]);
      expect(results[1]!.message).toBe("Бокс не знайдено.");
      expect(results[0]).toMatchObject({ code: a, boxStatus: "at_client", orderId });
    });

    it("події застосовуються за часом скана, а не за порядком у пакеті", async () => {
      const [code] = await batch(1);
      const orderId = await orderInProduction();
      const early = new Date(Date.now() - 600_000).toISOString();
      const late = new Date(Date.now() - 300_000).toISOString();
      // Повернення надіслано першим, але відскановано пізніше за видачу.
      const results = await processBoxEvents(t.db, lead(), [
        { code: code!, action: "return", occurredAt: late, deviceQueueId: "o-2" },
        { code: code!, action: "issue", orderId, occurredAt: early, deviceQueueId: "o-1" },
      ]);
      expect(results.map((r) => r.result)).toEqual(["ok", "ok"]);
      expect((await row(code!)).status).toBe("in_stock");
    });

    it("повторна відправка пакета нічого не дублює", async () => {
      const [code] = await batch(1);
      const orderId = await orderInProduction();
      const events = [{ code: code!, action: "issue" as const, orderId, deviceQueueId: "r-1" }];
      await processBoxEvents(t.db, lead(), events);
      const again = await processBoxEvents(t.db, lead(), events);
      expect(again[0]).toMatchObject({ result: "ok", duplicate: true });
      expect((await eventsOf(code!)).filter((e) => e.event === "issued")).toHaveLength(1);
    });

    it("від 1 до 20 подій, не сканери не можуть, відмова за правами дає error у відповіді", async () => {
      await expect(processBoxEvents(t.db, lead(), [])).rejects.toBeInstanceOf(ValidationError);
      const many = Array.from({ length: 21 }, () => ({
        code: "T-0001",
        action: "return" as const,
      }));
      await expect(processBoxEvents(t.db, lead(), many)).rejects.toBeInstanceOf(ValidationError);
      await expect(
        processBoxEvents(t.db, t.users.manager, [{ code: "T-0001", action: "return" }]),
      ).rejects.toBeInstanceOf(ForbiddenError);
      const [code] = await batch(1);
      const [r] = await processBoxEvents(t.db, lead(), [{ code: code!, action: "lose" }]);
      expect(r).toMatchObject({ result: "error" });
    });
  });

  describe("видача: замовлення, лічильник, картка цеху, продаж (D107, D108, D116)", () => {
    it("список замовлень для видачі: сьогоднішні у виробництві й запаковані своєї локації з лічильником", async () => {
      const [a] = await batch(1);
      const mine = await orderInProduction({
        orderDate: "2034-02-02",
        boxCount: 2,
        boxOwnership: "ours",
      });
      await recordBoxEvent(t.db, lead(), { code: a!, action: "issue", orderId: mine });
      const draft = (await t.create({ orderDate: "2034-02-02" })).id;
      const list = await listBoxIssueOrders(t.db, lead(), "2034-02-02");
      expect(list.map((o) => o.id)).toContain(mine);
      expect(list.map((o) => o.id)).not.toContain(draft);
      expect(list.find((o) => o.id === mine)).toMatchObject({
        needed: 2,
        issued: 1,
        clientName: "Кафе Тест",
      });
      expect(await listBoxIssueOrders(t.db, lead(), "2034-02-03")).toEqual([]);
      expect(
        (await listBoxIssueOrders(t.db, otherLocationLead, "2034-02-02")).map((o) => o.id),
      ).not.toContain(mine);
      expect((await listBoxIssueOrders(t.db, owner(), "2034-02-02")).map((o) => o.id)).toContain(
        mine,
      );
      // Власник бачить місто, вибране в шапці; роль з локацією чуже місто не отримає (D380).
      const idsIn = async (actor: ReturnType<typeof owner>, locationId: string) =>
        (await listBoxIssueOrders(t.db, actor, "2034-02-02", locationId)).map((o) => o.id);
      expect(await idsIn(owner(), t.location)).toContain(mine);
      expect(await idsIn(owner(), t.otherLocation)).not.toContain(mine);
      expect(await idsIn(lead(), t.otherLocation)).toContain(mine);
      expect(await idsIn(otherLocationLead, t.location)).not.toContain(mine);
      for (const role of ["manager", "accountant", "driver"] as const) {
        await expect(
          listBoxIssueOrders(t.db, t.users[role], "2034-02-02"),
          role,
        ).rejects.toBeInstanceOf(ForbiddenError);
      }
    });

    it("чужа тара не рахується в «потрібно»; лічильник боксів по замовленнях", async () => {
      const orderId = await orderInProduction({
        orderDate: "2034-02-04",
        boxCount: 3,
        boxOwnership: "client",
      });
      const list = await listBoxIssueOrders(t.db, lead(), "2034-02-04");
      expect(list.find((o) => o.id === orderId)!.needed).toBe(0);
      expect((await countIssuedBoxes(t.db, [orderId])).get(orderId)).toBeUndefined();
      expect(await countIssuedBoxes(t.db, [])).toEqual(new Map());
    });

    it("картка цеху показує «скільки з скількох боксів», і лише цифри, без грошей", async () => {
      const [a, b] = await batch(2);
      const date = "2034-02-06";
      const orderId = await orderInProduction({
        orderDate: date,
        boxCount: 2,
        boxOwnership: "ours",
      });
      await recordBoxEvent(t.db, lead(), { code: a!, action: "issue", orderId });
      await recordBoxEvent(t.db, t.users.production, { code: b!, action: "issue", orderId });
      const queue = await listProductionQueue(t.db, t.users.production, { date });
      const card = queue.cards.find((c) => c.id === orderId)!;
      expect(card).toMatchObject({ boxesNeeded: 2, boxesIssued: 2 });
    });

    it("бокси замовлення з кодами: видані й продані", async () => {
      const [a, b] = await batch(2);
      const orderId = await orderInProduction();
      await recordBoxEvent(t.db, lead(), { code: a!, action: "issue", orderId });
      await recordBoxEvent(t.db, lead(), { code: b!, action: "sell", orderId });
      const boxesOfOrder = await listOrderBoxes(t.db, orderId);
      expect(boxesOfOrder.map((x) => [x.code, x.statusLabel])).toEqual([
        [a, "У клієнта"],
        [b, "Продано"],
      ]);
    });

    it("продаж бокса: статус «Продано», позиція «Продаж боксу» з ціною типу (або 0 з позначкою)", async () => {
      const [code] = await batch(1);
      await t.db.update(boxTypes).set({ salePrice: "450" }).where(eq(boxTypes.id, typeId));
      const orderId = await orderInProduction();
      const r = await sellBoxToOrder(t.db, lead(), { orderId, code: code! });
      expect(r).toMatchObject({ priceMissing: false });
      expect((await row(code!)).status).toBe("sold");
      const items = await t.db.select().from(orderItems).where(eq(orderItems.orderId, orderId));
      const sale = items.find((i) => i.kind === "box_sale")!;
      expect(sale).toMatchObject({
        qty: "1.000",
        price: "450.00",
        amount: "450.00",
        boxTypeId: typeId,
      });
      expect((await t.db.select().from(orders).where(eq(orders.id, orderId)))[0]!.total).toBe(
        "2700.00",
      );

      await t.db.update(boxTypes).set({ salePrice: null }).where(eq(boxTypes.id, typeId));
      const [other] = await batch(1);
      await expect(sellBoxToOrder(t.db, lead(), { orderId, code: other! })).resolves.toMatchObject({
        priceMissing: true,
      });
    });

    it("продаж: лише власник і старший своєї локації; позиція не з'являється, якщо бокс продати не можна", async () => {
      const [code] = await batch(1);
      const orderId = await orderInProduction();
      for (const role of ["production", "manager", "accountant"] as const) {
        await expect(
          sellBoxToOrder(t.db, t.users[role], { orderId, code: code! }),
          role,
        ).rejects.toBeInstanceOf(ForbiddenError);
      }
      await expect(
        sellBoxToOrder(t.db, otherLocationLead, { orderId, code: code! }),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(sellBoxToOrder(t.db, owner(), { orderId, code: "T-9999" })).rejects.toThrow(
        "Бокс не знайдено.",
      );
      // Те саме через пакет сканів: локацію перевіряємо й там.
      const [sold] = await processBoxEvents(t.db, otherLocationLead, [
        { code: code!, action: "sell", orderId },
      ]);
      expect(sold!.result).toBe("error");
      expect((await row(code!)).status).toBe("in_stock");
      await sellBoxToOrder(t.db, owner(), { orderId, code: code! });
      const before = (await t.db.select().from(orderItems).where(eq(orderItems.orderId, orderId)))
        .length;
      await expect(sellBoxToOrder(t.db, owner(), { orderId, code: code! })).rejects.toBeInstanceOf(
        ValidationError,
      );
      expect(
        (await t.db.select().from(orderItems).where(eq(orderItems.orderId, orderId))).length,
      ).toBe(before);
    });
  });

  it("другий тип тари існує для тестів (страховка фікстури)", () => {
    expect(otherType).not.toBe(typeId);
  });
});
