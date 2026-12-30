import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  auditLog,
  boxTypes,
  clientAddresses,
  clientContacts,
  clients,
  integrationLogs,
  orders,
  shipments,
} from "@/db/schema";
import { payersText } from "@/constants/np";
import { recordCashEntry } from "@/server/cash";
import { updateContact } from "@/server/client-details";
import { ForbiddenError } from "@/server/guards";
import { NpError } from "@/server/np/client";
import { saveLocationSender, saveLocationThirdParty } from "@/server/np/settings";
import {
  createShipment,
  deleteShipment,
  getShipmentCard,
  loadShipmentForSticker,
  previewShipmentPrice,
} from "@/server/np/shipments";
import { listShipmentDay } from "@/server/np/shipment-day";
import { fetchStickerPdf, stickerUrl } from "@/server/np/sticker";
import { transitionOrder } from "@/server/order-status";
import { getOrder, updateOrder } from "@/server/orders";
import { USER_ROLES } from "@/server/permissions";
import { ValidationError } from "@/server/errors";
import { type OrderTestContext, setupOrderTests } from "./order-helpers";

type Handler = (method: string, props: Record<string, unknown>) => unknown;

/** Підмінений API Нової Пошти: відповідь за методом, усі виклики запам'ятовуються. */
function fakeNp(handler: Handler) {
  const calls: { method: string; props: Record<string, unknown> }[] = [];
  const fetchImpl = vi.fn((_url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as {
      modelName: string;
      calledMethod: string;
      methodProperties: Record<string, unknown>;
    };
    const method = `${body.modelName}/${body.calledMethod}`;
    calls.push({ method, props: body.methodProperties });
    const result = handler(method, body.methodProperties);
    if (result instanceof Error) return Promise.reject(result);
    const payload =
      typeof result === "object" && result !== null && "errors" in result
        ? { success: false, data: [], ...(result as object) }
        : { success: true, data: result, errors: [] };
    return Promise.resolve(new Response(JSON.stringify(payload)));
  });
  return { calls, api: { apiKey: "key", fetchImpl: fetchImpl as never, retryDelayMs: 0 } };
}

const HAPPY: Handler = (method) => {
  switch (method) {
    case "Counterparty/save":
      return [{ Ref: "cp1", ContactPerson: { data: [{ Ref: "cn1" }] } }];
    case "ContactPerson/save":
      return [{ Ref: "cn1" }];
    case "InternetDocument/getDocumentPrice":
      return [{ Cost: 85 }];
    case "InternetDocument/save":
      return [{ Ref: "doc-ref-1", IntDocNumber: "20450000000001", CostOnSite: "85" }];
    case "InternetDocument/delete":
      return [{ Ref: "doc-ref-1" }];
    default:
      return [];
  }
};

describe("накладні Нової Пошти із замовлення (B10, PR 3)", () => {
  let t: OrderTestContext;
  let orderId: string;
  let addressId: string;
  let typeId: string;
  const owner = () => t.users.owner;

  beforeAll(async () => {
    t = await setupOrderTests();
    await saveLocationSender(t.db, owner(), {
      locationId: t.location,
      senderRef: "s1",
      contactRef: "c1",
      addressRef: "a1",
      cityRef: "sender-city",
      phone: "+380441112233",
    });
    typeId = (await t.db.select().from(boxTypes)).find((x) => !x.isClientOwned)!.id;
    await t.db.update(boxTypes).set({ emptyWeightKg: "1.500" }).where(eq(boxTypes.id, typeId));
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });

  beforeEach(async () => {
    await t.db.delete(shipments);
    await t.db.delete(clientContacts);
    // Тип і ЄДРПОУ клієнта з попереднього тесту не переходять у наступний.
    await t.db
      .update(clients)
      .set({ legalType: null, edrpou: null })
      .where(eq(clients.id, t.client.id));
    const [address] = await t.db
      .insert(clientAddresses)
      .values({
        clientId: t.client.id,
        kind: "np_warehouse",
        cityText: "Київ",
        npCityRef: "city-kyiv",
        npWarehouseRef: "wh-5",
        npWarehouseNumber: "5",
        isResolved: true,
      })
      .returning();
    addressId = address!.id;
    const created = await t.create({
      orderDate: "2034-02-10",
      deliveryMethod: "np",
      addressId,
      recipientName: "Коваль Олена",
      recipientPhone: "+380501234567",
      boxTypeId: typeId,
      boxCount: 2,
      kgSold: 30,
    });
    orderId = created.id;
    await transitionOrder(t.db, owner(), orderId, "confirmed");
  });

  it("«Дані отримувача» виправляє старший локації й менеджер у запакованому, доки ТТН немає (D437)", async () => {
    const fix = (actor: typeof t.users.manager, phone: string) =>
      updateOrder(
        t.db,
        actor,
        orderId,
        { recipientName: "Коваль Олена", recipientPhone: phone },
        { manual: true },
      );
    await fix(t.users.location_lead, "050 111 22 33");
    await transitionOrder(t.db, owner(), orderId, "packed");
    await fix(t.users.manager, "050 111 22 44");
    await fix(t.users.location_lead, "050 111 22 55");
    expect((await getOrder(t.db, owner(), orderId))!.recipientPhone).toBe("+380501112255");

    // Інші поля, цех, чужа локація і готова ТТН: усе, як раніше.
    await expect(
      updateOrder(t.db, t.users.location_lead, orderId, {
        recipientPhone: "0501112266",
        kgSold: 5,
      }),
    ).rejects.toThrow(ForbiddenError);
    await expect(fix(t.users.production, "0501112266")).rejects.toThrow(ForbiddenError);
    await expect(fix(t.otherLead, "0501112266")).rejects.toThrow(ForbiddenError);
    await createShipment(t.db, owner(), { orderId }, fakeNp(HAPPY).api);
    await expect(fix(t.users.location_lead, "0501112266")).rejects.toThrow(ForbiddenError);
  });

  it("замовлення перенесли в іншу локацію: накладна йде за ним і просить створити нову (D438)", async () => {
    const { id } = await createShipment(t.db, owner(), { orderId }, fakeNp(HAPPY).api);
    await updateOrder(t.db, owner(), orderId, { locationId: t.otherLocation }, { manual: true });
    expect((await loadShipmentForSticker(t.db, t.otherLead, id)).npRef).toBe("doc-ref-1");
    await expect(loadShipmentForSticker(t.db, t.users.location_lead, id)).rejects.toThrow(
      ForbiddenError,
    );
    const { rows } = await listShipmentDay(t.db, t.otherLead, { date: "2034-02-10" });
    expect(rows.find((row) => row.orderId === orderId)!.ttnChanges).toEqual(["локація"]);
  });

  it("екран накладних знає платника кожного замовлення (D440)", async () => {
    await updateOrder(t.db, t.users.manager, orderId, { npPayer: "Sender" });
    const { rows } = await listShipmentDay(t.db, owner(), { date: "2034-02-10" });
    expect(rows.find((row) => row.orderId === orderId)!.payer).toBe("Sender");
    expect(payersText(["Sender", "Sender"])).toBe("платник доставки: відправник");
    expect(payersText(["Sender", "Recipient"])).toBe("платники доставки різні");
  });

  it("чуже замовлення для старшого локації те саме, що неіснуюче (D441)", async () => {
    const message = (run: Promise<unknown>) =>
      run.then(
        () => "ok",
        (e: Error) => e.message,
      );
    const missing = "00000000-0000-4000-8000-000000000000";
    await transitionOrder(t.db, owner(), orderId, "packed");
    for (const id of [orderId, missing]) {
      const lead = t.otherLead;
      expect([
        await message(transitionOrder(t.db, lead, id, "draft")),
        await message(updateOrder(t.db, lead, id, { comment: "x" })),
        await message(recordCashEntry(t.db, lead, { orderId: id, amount: "1" })),
        await message(createShipment(t.db, lead, { orderId: id }, fakeNp(HAPPY).api)),
      ]).toEqual(Array(4).fill("Замовлення не знайдено."));
    }
  });

  it("блок: ТТН ще немає, умови виконані, вага = лід + бокси, суми бачать ролі з грошима", async () => {
    const card = (await getShipmentCard(t.db, t.users.manager, orderId))!;
    expect(card.blockers).toEqual([]);
    expect(card.shipment).toBeNull();
    expect(card.params.seats).toBe(2);
    expect(card.params.emptyWeightKnown).toBe(true);
    expect(card.params.weightKg).toBeGreaterThan(30);
    expect(card.canSeeMoney).toBe(true);
    const lead = (await getShipmentCard(t.db, t.users.location_lead, orderId))!;
    expect(lead.canSeeMoney).toBe(false);
  });

  it("блок бачать лише власник, менеджер і старший своєї локації", async () => {
    for (const role of USER_ROLES) {
      const card = await getShipmentCard(t.db, t.users[role], orderId);
      const allowed = role === "owner" || role === "manager" || role === "location_lead";
      expect(card !== null, role).toBe(allowed);
    }
    expect(await getShipmentCard(t.db, t.otherLead, orderId)).toBeNull();
  });

  it("створення: одержувач, вартість, накладна; усе записано, у журналі викликів немає ключа", async () => {
    const np = fakeNp(HAPPY);
    const result = await createShipment(
      t.db,
      t.users.manager,
      { orderId, payer: "Recipient" },
      np.api,
    );
    expect(result).toMatchObject({ ttnNumber: "20450000000001", duplicate: false });
    const doc = np.calls.find((c) => c.method === "InternetDocument/save")!.props;
    expect(doc).toMatchObject({
      PayerType: "Recipient",
      PaymentMethod: "Cash",
      Description: "Сухий лід",
      SeatsAmount: "2",
      CitySender: "sender-city",
      Sender: "s1",
      CityRecipient: "city-kyiv",
      RecipientAddress: "wh-5",
      RecipientsPhone: "380501234567",
      SendersPhone: "380441112233",
      Recipient: "cp1",
      ContactRecipient: "cn1",
    });
    expect(Number(doc.Weight)).toBeGreaterThan(30);
    expect(np.calls.find((c) => c.method === "Counterparty/save")!.props).toMatchObject({
      LastName: "Коваль",
      FirstName: "Олена",
      Phone: "380501234567",
      CounterpartyType: "PrivatePerson",
    });
    const [row] = await t.db.select().from(shipments).where(eq(shipments.orderId, orderId));
    expect(row).toMatchObject({
      status: "created",
      npRef: "doc-ref-1",
      ttnNumber: "20450000000001",
      costUah: "85.00",
      recipientCounterpartyRef: "cp1",
    });
    expect(JSON.stringify(await t.db.select().from(integrationLogs))).not.toContain('"key"');
    // Запис про накладну потрапив у журнал змін.
    const audit = await t.db.select().from(auditLog).where(eq(auditLog.tableName, "shipments"));
    expect(audit.length).toBeGreaterThan(0);
    const card = (await getShipmentCard(t.db, t.users.manager, orderId))!;
    expect(card.shipment).toMatchObject({ ttnNumber: "20450000000001", costUah: "85.00" });
    expect(card.blockers).toEqual([]);
    // Старший локації вартості не бачить.
    const lead = (await getShipmentCard(t.db, t.users.location_lead, orderId))!;
    expect(lead.shipment!.costUah).toBeUndefined();
  });

  it("юрособа-отримувач з адреси: контрагент-організація за її ЄДРПОУ, контакт клієнта не чіпаємо (D307)", async () => {
    await t.db
      .update(clientAddresses)
      .set({ recipientCompany: 'ТОВ "Тестова фірма"', recipientEdrpou: "12345678" })
      .where(eq(clientAddresses.id, addressId));
    // У клієнта свій ЄДРПОУ, інший: для цієї посилки головніший код з адреси.
    await t.db
      .update(clients)
      .set({ legalType: "company", edrpou: "87654321" })
      .where(eq(clients.id, t.client.id));
    await t.db.insert(clientContacts).values({
      clientId: t.client.id,
      name: "Олена",
      phone: "+380501234567",
    });
    const np = fakeNp(HAPPY);
    await createShipment(t.db, owner(), { orderId }, np.api);
    expect(np.calls.find((c) => c.method === "Counterparty/save")!.props).toEqual({
      CounterpartyType: "Organization",
      CounterpartyProperty: "Recipient",
      EDRPOU: "12345678",
    });
    expect(np.calls.find((c) => c.method === "ContactPerson/save")!.props).toMatchObject({
      CounterpartyRef: "cp1",
      LastName: "Коваль",
      FirstName: "Олена",
      Phone: "380501234567",
    });
    const doc = np.calls.find((c) => c.method === "InternetDocument/save")!.props;
    expect(doc).toMatchObject({ Recipient: "cp1", ContactRecipient: "cn1" });
    // Посилання організації не потрапили в контакт самого клієнта.
    const [contact] = await t.db.select().from(clientContacts);
    expect(contact).toMatchObject({ npCounterpartyRef: null, npContactRef: null });
  });

  it("без ЄДРПОУ в адресі лишається код клієнта-юрособи, як і було", async () => {
    await t.db
      .update(clients)
      .set({ legalType: "company", edrpou: "87654321" })
      .where(eq(clients.id, t.client.id));
    const np = fakeNp(HAPPY);
    await createShipment(t.db, owner(), { orderId }, np.api);
    expect(np.calls.find((c) => c.method === "Counterparty/save")!.props).toMatchObject({
      CounterpartyType: "Organization",
      EDRPOU: "87654321",
    });
  });

  it("одержувач-юрособа платить безготівкою, людина й відправник готівкою (D357)", async () => {
    const paymentOf = async (payer?: "Sender" | "Recipient") => {
      await t.db.delete(shipments);
      const np = fakeNp(HAPPY);
      await createShipment(t.db, owner(), { orderId, payer }, np.api);
      return np.calls.find((c) => c.method === "InternetDocument/save")!.props.PaymentMethod;
    };
    expect(await paymentOf()).toBe("Cash");
    await t.db
      .update(clients)
      .set({ legalType: "company", edrpou: "87654321" })
      .where(eq(clients.id, t.client.id));
    expect(await paymentOf()).toBe("NonCash");
    expect(await paymentOf("Sender")).toBe("Cash");
  });

  it("новий відправник: збережені одержувачі забуваються, ТТН створює їх заново (D358)", async () => {
    await t.db.insert(clientContacts).values({
      clientId: t.client.id,
      name: "Олена",
      phone: "+380501234567",
      npCounterpartyRef: "old-cp",
      npContactRef: "old-cn",
    });
    const sender = {
      locationId: t.location,
      contactRef: "c1",
      addressRef: "a1",
      cityRef: "sender-city",
      phone: "+380441112233",
    };
    // Той самий відправник: нічого не скидаємо.
    await saveLocationSender(t.db, owner(), { ...sender, senderRef: "s1" });
    let [contact] = await t.db.select().from(clientContacts);
    expect(contact!.npCounterpartyRef).toBe("old-cp");

    await saveLocationSender(t.db, owner(), { ...sender, senderRef: "s-company" });
    [contact] = await t.db.select().from(clientContacts);
    expect(contact).toMatchObject({ npCounterpartyRef: null, npContactRef: null });
    const np = fakeNp(HAPPY);
    await createShipment(t.db, owner(), { orderId }, np.api);
    expect(np.calls.some((c) => c.method === "Counterparty/save")).toBe(true);
    await saveLocationSender(t.db, owner(), { ...sender, senderRef: "s1" });
  });

  it("контрагент запам'ятовується в контакті з тим самим ім'ям і телефоном і вдруге не створюється", async () => {
    await t.db.insert(clientContacts).values({
      clientId: t.client.id,
      name: "Коваль Олена",
      phone: "+380501234567",
    });
    const first = fakeNp(HAPPY);
    await createShipment(t.db, owner(), { orderId }, first.api);
    const [contact] = await t.db.select().from(clientContacts);
    expect(contact).toMatchObject({ npCounterpartyRef: "cp1", npContactRef: "cn1" });
    await deleteShipment(t.db, owner(), orderId, first.api);
    const second = fakeNp(HAPPY);
    await createShipment(t.db, owner(), { orderId }, second.api);
    expect(second.calls.some((c) => c.method === "Counterparty/save")).toBe(false);
  });

  it("обрив під час створення: другої ТТН немає, накладна пояснює, що перевірити", async () => {
    let created = 0;
    const np = fakeNp((method) => {
      if (method !== "InternetDocument/save") return HAPPY(method, {});
      created += 1;
      return Object.assign(new Error("timeout"), { name: "TimeoutError" });
    });
    await expect(createShipment(t.db, owner(), { orderId }, np.api)).rejects.toThrow(
      "Перевірте в кабінеті",
    );
    expect(created).toBe(1);
    const [row] = await t.db.select().from(shipments);
    expect(row).toMatchObject({ status: "error", creatingSince: null });
    // Після перевірки в кабінеті можна створити ще раз.
    await createShipment(t.db, owner(), { orderId }, fakeNp(HAPPY).api);
  });

  it("поки ТТН створюється, друга вкладка її не створює й не видаляє", async () => {
    let second: unknown = null;
    let removal: unknown = null;
    const base = fakeNp(HAPPY);
    const fetchImpl = async (url: string, init: RequestInit) => {
      const isSave = String(init.body).includes('"InternetDocument"');
      if (isSave && second === null) {
        second = await createShipment(t.db, t.users.manager, { orderId }, base.api).catch(
          (error: unknown) => error,
        );
        removal = await deleteShipment(t.db, owner(), orderId, base.api).catch(
          (error: unknown) => error,
        );
      }
      return (base.api.fetchImpl as unknown as (u: string, i: RequestInit) => unknown)(url, init);
    };
    await createShipment(
      t.db,
      owner(),
      { orderId },
      { ...base.api, fetchImpl: fetchImpl as never },
    );
    expect(second).toBeInstanceOf(ValidationError);
    expect(removal).toBeInstanceOf(ValidationError);
    expect(base.calls.filter((c) => c.method === "InternetDocument/save")).toHaveLength(1);
    const [row] = await t.db.select().from(shipments);
    expect(row).toMatchObject({ status: "created", creatingSince: null });
  });

  it("покинута спроба (сервер зупинили) за кілька хвилин не заважає", async () => {
    await createShipment(t.db, owner(), { orderId }, fakeNp(HAPPY).api);
    await t.db
      .update(shipments)
      .set({ npRef: null, ttnNumber: null, status: "draft", creatingSince: new Date(0) });
    const again = await createShipment(t.db, owner(), { orderId }, fakeNp(HAPPY).api);
    expect(again.duplicate).toBe(false);
  });

  const byName: Handler = (method, props) => {
    const id = String(props.EDRPOU ?? props.LastName);
    if (method === "Counterparty/save") {
      return [{ Ref: `cp-${id}`, ContactPerson: { data: [{ Ref: `cn-${id}` }] } }];
    }
    if (method === "ContactPerson/save") return [{ Ref: `cn-${id}` }];
    return HAPPY(method, props);
  };
  const lastSave = (np: ReturnType<typeof fakeNp>) =>
    np.calls.filter((c) => c.method === "InternetDocument/save").at(-1)!.props;

  it("інше ім'я з тим самим телефоном: одержувач новий, а не запам'ятований", async () => {
    await t.db.insert(clientContacts).values({
      clientId: t.client.id,
      name: "Коваль Олена",
      phone: "+380501234567",
    });
    const np = fakeNp(byName);
    await createShipment(t.db, owner(), { orderId }, np.api);
    await deleteShipment(t.db, owner(), orderId, np.api);
    await updateOrder(t.db, t.users.manager, orderId, { recipientName: "Петренко Іван" });
    await createShipment(t.db, owner(), { orderId }, np.api);
    expect(lastSave(np).ContactRecipient).toBe("cn-Петренко");
  });

  it("зміна контакту забуває одержувача, а клієнт-ТОВ отримує накладну на організацію", async () => {
    const [contact] = await t.db
      .insert(clientContacts)
      .values({ clientId: t.client.id, name: "Коваль Олена", phone: "+380501234567" })
      .returning();
    const np = fakeNp(byName);
    await createShipment(t.db, owner(), { orderId }, np.api);
    await deleteShipment(t.db, owner(), orderId, np.api);
    await t.db
      .update(clients)
      .set({ legalType: "company", edrpou: "12345678" })
      .where(eq(clients.id, t.client.id));
    await createShipment(t.db, owner(), { orderId }, np.api);
    expect(lastSave(np)).toMatchObject({ Recipient: "cp-12345678", PaymentMethod: "NonCash" });
    await updateContact(t.db, owner(), contact!.id, {
      name: "Петренко Іван",
      phone: "+380501234567",
      role: null,
    });
    const [after] = await t.db.select().from(clientContacts);
    expect(after).toMatchObject({ npCounterpartyRef: null, npContactRef: null });
  });

  it("повторне створення не робить нового виклику і не дублює накладну", async () => {
    const first = fakeNp(HAPPY);
    await createShipment(t.db, owner(), { orderId }, first.api);
    const second = fakeNp(HAPPY);
    const again = await createShipment(t.db, owner(), { orderId }, second.api);
    expect(again).toMatchObject({ duplicate: true, ttnNumber: "20450000000001" });
    expect(second.calls).toHaveLength(0);
    expect(await t.db.select().from(shipments)).toHaveLength(1);
  });

  it("помилка Нової Пошти: накладна зі статусом «Помилка» й текстом, повтор оновлює той самий запис", async () => {
    const failing = fakeNp((method) =>
      method === "InternetDocument/save"
        ? { errors: ["RecipientAddress is invalid"] }
        : HAPPY(method, {}),
    );
    await expect(createShipment(t.db, owner(), { orderId }, failing.api)).rejects.toThrow(
      "RecipientAddress is invalid",
    );
    let [row] = await t.db.select().from(shipments).where(eq(shipments.orderId, orderId));
    expect(row).toMatchObject({
      status: "error",
      errorText: "RecipientAddress is invalid",
      npRef: null,
    });
    const card = (await getShipmentCard(t.db, owner(), orderId))!;
    expect(card.shipment!.errorText).toContain("RecipientAddress");
    // Помилкова спроба не блокує повторне створення.
    expect(card.blockers).toEqual([]);
    await createShipment(t.db, owner(), { orderId }, fakeNp(HAPPY).api);
    [row] = await t.db.select().from(shipments).where(eq(shipments.orderId, orderId));
    expect(row).toMatchObject({ status: "created", errorText: null });
    expect(await t.db.select().from(shipments)).toHaveLength(1);
  });

  it("платник доставки з замовлення: без вибору ТТН бере його, блок показує його типовим (D356)", async () => {
    const order = (await getOrder(t.db, owner(), orderId))!;
    expect(order.npPayer).toBe("Recipient");
    await updateOrder(t.db, owner(), orderId, { npPayer: "Sender" });
    expect((await getShipmentCard(t.db, owner(), orderId))!.payer).toBe("Sender");
    const np = fakeNp(HAPPY);
    await createShipment(t.db, owner(), { orderId }, np.api);
    const doc = np.calls.find((c) => c.method === "InternetDocument/save")!.props;
    expect(doc.PayerType).toBe("Sender");
    const [row] = await t.db.select().from(shipments).where(eq(shipments.orderId, orderId));
    expect(row!.payer).toBe("Sender");

    // Вибір у блоці накладної важить більше за замовлення, але лише для цієї накладної.
    await t.db.delete(shipments);
    const chosen = fakeNp(HAPPY);
    await createShipment(t.db, owner(), { orderId, payer: "Recipient" }, chosen.api);
    expect(chosen.calls.find((c) => c.method === "InternetDocument/save")!.props.PayerType).toBe(
      "Recipient",
    );
    expect((await getOrder(t.db, owner(), orderId))!.npPayer).toBe("Sender");
  });

  it("третя особа: без неї ТТН не створюється, з нею йде її посилання й безготівка (D400)", async () => {
    await updateOrder(t.db, owner(), orderId, { npPayer: "ThirdPerson" });
    const missing = fakeNp(HAPPY);
    await expect(createShipment(t.db, owner(), { orderId }, missing.api)).rejects.toThrow(
      "не задано третю особу",
    );
    expect(missing.calls).toHaveLength(0);
    expect(await t.db.select().from(shipments)).toHaveLength(0);

    await saveLocationThirdParty(t.db, owner(), {
      locationId: t.location,
      ref: "third-1",
      name: "ТОВ Платник",
    });
    expect(await getShipmentCard(t.db, owner(), orderId)).toMatchObject({
      payer: "ThirdPerson",
      thirdPartyName: "ТОВ Платник",
    });
    const np = fakeNp(HAPPY);
    await createShipment(t.db, owner(), { orderId }, np.api);
    expect(np.calls.find((c) => c.method === "InternetDocument/save")!.props).toMatchObject({
      PayerType: "ThirdPerson",
      ThirdPerson: "third-1",
      PaymentMethod: "NonCash",
    });
    // Одержувач лишається приватною особою.
    expect(np.calls.find((c) => c.method === "Counterparty/save")!.props.CounterpartyType).toBe(
      "PrivatePerson",
    );
    const [row] = await t.db.select().from(shipments).where(eq(shipments.orderId, orderId));
    expect(row!.payer).toBe("ThirdPerson");

    // Інший платник: третьої особи в накладній немає, навіть коли її задано.
    await t.db.delete(shipments);
    const usual = fakeNp(HAPPY);
    await createShipment(t.db, owner(), { orderId, payer: "Recipient" }, usual.api);
    const doc = usual.calls.find((c) => c.method === "InternetDocument/save")!.props;
    expect(doc.PaymentMethod).toBe("Cash");
    expect(doc).not.toHaveProperty("ThirdPerson");
    await saveLocationThirdParty(t.db, owner(), { locationId: t.location, ref: "", name: "" });
  });

  it("платник лише для Нової Пошти: зі зміною способу доставки повертається одержувач (D356)", async () => {
    await updateOrder(t.db, owner(), orderId, { npPayer: "Sender" });
    await updateOrder(t.db, owner(), orderId, { deliveryMethod: "pickup", addressId: null });
    expect((await getOrder(t.db, owner(), orderId))!.npPayer).toBe("Recipient");
    const pickup = await t.create({ orderDate: "2034-02-11", kgSold: 5, npPayer: "Sender" });
    expect((await getOrder(t.db, owner(), pickup.id))!.npPayer).toBe("Recipient");
  });

  it("відділення з лімітом ваги на місце: ТТН створюється з вагою в межах ліміту (D355)", async () => {
    await t.db.delete(shipments).where(eq(shipments.orderId, orderId));
    const limited = fakeNp((method, props) =>
      method === "InternetDocument/save" && Number(props.Weight) > Number(props.SeatsAmount)
        ? { errors: ["Recipient Warehouse max allowed weight: 1"] }
        : HAPPY(method, props),
    );
    await createShipment(t.db, owner(), { orderId }, limited.api);
    const saves = limited.calls.filter((c) => c.method === "InternetDocument/save");
    expect(saves).toHaveLength(2);
    const seats = Number(saves[1]!.props.SeatsAmount);
    expect(Number(saves[0]!.props.Weight)).toBeGreaterThan(seats);
    expect(saves[1]!.props.Weight).toBe(String(seats));
    const [row] = await t.db.select().from(shipments).where(eq(shipments.orderId, orderId));
    expect(row).toMatchObject({ status: "created", weightKg: `${seats}.000`, errorText: null });
    await t.db.delete(shipments).where(eq(shipments.orderId, orderId));

    // Вага вже в межах ліміту: повторювати нічого, помилка як є.
    const other = fakeNp((method, props) =>
      method === "InternetDocument/save"
        ? { errors: ["Recipient Warehouse max allowed weight: 1000"] }
        : HAPPY(method, props),
    );
    await expect(createShipment(t.db, owner(), { orderId }, other.api)).rejects.toThrow(
      "max allowed weight: 1000",
    );
    expect(other.calls.filter((c) => c.method === "InternetDocument/save")).toHaveLength(1);
    await t.db.delete(shipments).where(eq(shipments.orderId, orderId));
  });

  it("замовлення змінили після створення ТТН: блок і екран накладних кажуть, що саме (D425)", async () => {
    await createShipment(t.db, owner(), { orderId }, fakeNp(HAPPY).api);
    const dayRow = async () =>
      (await listShipmentDay(t.db, owner(), { date: "2034-02-10" })).rows.find(
        (row) => row.orderId === orderId,
      )!;
    const changes = async () => {
      const card = (await getShipmentCard(t.db, owner(), orderId))!.ttnChanges;
      const row = await dayRow();
      expect(row.ttnChanges).toEqual(card);
      expect(row.weightLimited).toBe(false);
      return card;
    };
    const change = (input: Parameters<typeof updateOrder>[3]) =>
      updateOrder(t.db, t.users.manager, orderId, input, { manual: true });
    expect(await changes()).toEqual([]);

    await change({ comment: "Подзвонити перед відправкою" });
    expect(await changes()).toEqual([]);

    const [other] = await t.db
      .insert(clientAddresses)
      .values({
        clientId: t.client.id,
        kind: "np_warehouse",
        cityText: "Львів",
        npCityRef: "city-lviv",
        npWarehouseRef: "wh-7",
        npWarehouseNumber: "7",
        isResolved: true,
      })
      .returning();
    await change({ addressId: other!.id });
    expect(await changes()).toEqual(["адреса"]);
    await change({ kgSold: 45, boxCount: 3 });
    expect(await changes()).toEqual(["адреса", "вага чи місця"]);
    expect((await dayRow()).seats).toBe(2); // місця з ТТН, а не з нового замовлення
    await change({ recipientName: "Петренко Іван" });
    expect(await changes()).toEqual(["адреса", "отримувач", "вага чи місця"]);

    // ТТН, створена раніше, без записаних даних замовлення: порівнюємо з самою накладною.
    await t.db.update(shipments).set({ responsePayload: {} }).where(eq(shipments.orderId, orderId));
    expect(await changes()).toEqual(["адреса", "вага чи місця"]);

    // Посилку вже передали: видаляти й створювати ТТН пізно.
    await t.db.update(shipments).set({ status: "sent" }).where(eq(shipments.orderId, orderId));
    expect((await getShipmentCard(t.db, owner(), orderId))!.ttnChanges).toEqual([]);
  });

  it("вагу зменшив ліміт відділення: це не зміна замовлення (D355, D425)", async () => {
    const limited = fakeNp((method, props) =>
      method === "InternetDocument/save" && Number(props.Weight) > Number(props.SeatsAmount)
        ? { errors: ["Recipient Warehouse max allowed weight: 1"] }
        : HAPPY(method, props),
    );
    await createShipment(t.db, owner(), { orderId }, limited.api);
    const row = (await listShipmentDay(t.db, owner(), { date: "2034-02-10" })).rows.find(
      (item) => item.orderId === orderId,
    )!;
    expect(row).toMatchObject({ weightLimited: true, ttnChanges: [] });
  });

  it("мережева помилка теж записується, наступна спроба проходить", async () => {
    const down = fakeNp((method) =>
      method === "Counterparty/save" ? new TypeError("fetch failed") : [],
    );
    await expect(createShipment(t.db, owner(), { orderId }, down.api)).rejects.toBeInstanceOf(
      NpError,
    );
    const [row] = await t.db.select().from(shipments);
    expect(row!.status).toBe("error");
    expect(row!.errorText).toContain("Немає зв'язку");
  });

  it("умови: без телефона, з неуточненою адресою, одним словом у імені створити не можна, нічого не викликається", async () => {
    const np = fakeNp(HAPPY);
    await t.db.update(orders).set({ recipientPhone: null }).where(eq(orders.id, orderId));
    await expect(createShipment(t.db, owner(), { orderId }, np.api)).rejects.toThrow("телефон");
    await t.db
      .update(orders)
      .set({ recipientPhone: "+380501234567" })
      .where(eq(orders.id, orderId));
    await t.db
      .update(clientAddresses)
      .set({ isResolved: false })
      .where(eq(clientAddresses.id, addressId));
    await expect(createShipment(t.db, owner(), { orderId }, np.api)).rejects.toThrow("уточнення");
    await t.db
      .update(clientAddresses)
      .set({ isResolved: true })
      .where(eq(clientAddresses.id, addressId));
    await t.db.update(orders).set({ recipientName: "Олена" }).where(eq(orders.id, orderId));
    await expect(createShipment(t.db, owner(), { orderId }, np.api)).rejects.toThrow("Прізвище");
    expect(np.calls.filter((c) => c.method === "InternetDocument/save")).toHaveLength(0);
    // Помилка введення не лишає чернетки з «помилкою» для іншої причини: запис є лише після перевірок.
  });

  it("права: цех, бухгалтер, водій, чужий старший локації й менеджер без права не створюють", async () => {
    for (const role of ["production", "accountant", "driver"] as const) {
      await expect(
        createShipment(t.db, t.users[role], { orderId }, fakeNp(HAPPY).api),
        role,
      ).rejects.toThrow(ForbiddenError);
    }
    await expect(createShipment(t.db, t.otherLead, { orderId }, fakeNp(HAPPY).api)).rejects.toThrow(
      ForbiddenError,
    );
    await expect(
      createShipment(t.db, t.users.location_lead, { orderId }, fakeNp(HAPPY).api),
    ).resolves.toMatchObject({ duplicate: false });
  });

  it("вартість до створення: лише ролям з грошима, нічого не записує", async () => {
    const np = fakeNp(HAPPY);
    expect(await previewShipmentPrice(t.db, owner(), { orderId }, np.api)).toEqual({ costUah: 85 });
    await expect(
      previewShipmentPrice(t.db, t.users.location_lead, { orderId }, np.api),
    ).rejects.toThrow(ForbiddenError);
    expect(await t.db.select().from(shipments)).toHaveLength(0);
  });

  it("видалення: викликає Нову Пошту, прибирає запис, дозволяє створити нову; відмова Нової Пошти нічого не видаляє", async () => {
    await createShipment(t.db, owner(), { orderId }, fakeNp(HAPPY).api);
    const refusing = fakeNp((method) =>
      method === "InternetDocument/delete" ? { errors: ["Document already sent"] } : [],
    );
    await expect(deleteShipment(t.db, owner(), orderId, refusing.api)).rejects.toThrow(
      "Document already sent",
    );
    expect(await t.db.select().from(shipments)).toHaveLength(1);
    const ok = fakeNp(HAPPY);
    await deleteShipment(t.db, owner(), orderId, ok.api);
    expect(ok.calls.find((c) => c.method === "InternetDocument/delete")!.props).toEqual({
      DocumentRefs: "doc-ref-1",
    });
    expect(await t.db.select().from(shipments)).toHaveLength(0);
    await expect(deleteShipment(t.db, owner(), orderId, ok.api)).rejects.toThrow(ValidationError);
    await createShipment(t.db, owner(), { orderId }, fakeNp(HAPPY).api);
    expect(await t.db.select().from(shipments)).toHaveLength(1);
  });

  it("видалення: накладну вже видалили в кабінеті, тож прибираємо її лише в нас (D393)", async () => {
    await createShipment(t.db, owner(), { orderId }, fakeNp(HAPPY).api);
    const answer = (code: string) =>
      fakeNp((method) =>
        method === "InternetDocument/delete"
          ? { errors: ["Document not found"] }
          : [{ Number: "20450000000001", StatusCode: code }],
      );
    // Накладна в кабінеті ще є: відмову показуємо, запис лишається.
    await expect(deleteShipment(t.db, owner(), orderId, answer("1").api)).rejects.toThrow(
      "Document not found",
    );
    expect(await t.db.select().from(shipments)).toHaveLength(1);
    await deleteShipment(t.db, owner(), orderId, answer("2").api);
    expect(await t.db.select().from(shipments)).toHaveLength(0);
  });

  it("стікер: адреса з ключем лише на сервері, PDF віддається, помилки без адреси", async () => {
    expect(stickerUrl("ref/1", "k")).toContain("/apiKey/k");
    const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 1, 2, 3]);
    const okFetch = vi.fn(() => Promise.resolve(new Response(pdf, { status: 200 })));
    const bytes = await fetchStickerPdf(t.db, "doc-ref-1", {
      apiKey: "SECRETKEY",
      fetchImpl: okFetch as never,
    });
    expect(bytes.length).toBe(pdf.length);
    const html = vi.fn(() => Promise.resolve(new Response("<html>err</html>", { status: 200 })));
    const error = await fetchStickerPdf(t.db, "doc-ref-1", {
      apiKey: "SECRETKEY",
      fetchImpl: html as never,
    }).catch((e) => e);
    expect(error).toBeInstanceOf(NpError);
    expect(error.message).not.toContain("SECRETKEY");
    await expect(
      fetchStickerPdf(t.db, "x", { apiKey: null, fetchImpl: okFetch as never }),
    ).rejects.toThrow("Ключ Нової Пошти не налаштовано");
    const logs = JSON.stringify(await t.db.select().from(integrationLogs));
    expect(logs).not.toContain("SECRETKEY");
    expect(logs).toContain("printMarking100x100");
  });

  it("доступ до стікера: лише з правом і своєї локації", async () => {
    await createShipment(t.db, owner(), { orderId }, fakeNp(HAPPY).api);
    const [row] = await t.db.select().from(shipments);
    expect(await loadShipmentForSticker(t.db, t.users.manager, row!.id)).toMatchObject({
      ttnNumber: "20450000000001",
    });
    await expect(loadShipmentForSticker(t.db, t.users.production, row!.id)).rejects.toThrow(
      ForbiddenError,
    );
    await expect(loadShipmentForSticker(t.db, t.otherLead, row!.id)).rejects.toThrow(
      ForbiddenError,
    );
    await expect(
      loadShipmentForSticker(t.db, owner(), "00000000-0000-4000-8000-000000000000"),
    ).rejects.toThrow(ValidationError);
  });

  it("кур'єр за адресою (D249): адреса одержувача в кабінеті НП, послуга WarehouseDoors, повтор без нової адреси", async () => {
    const [door] = await t.db
      .insert(clientAddresses)
      .values({
        clientId: t.client.id,
        kind: "np_address",
        cityText: "Київ",
        npCityRef: "city-kyiv",
        npStreetRef: "street-1",
        npStreetName: "вул. Хрещатик",
        building: "22",
        flat: "5",
        addressText: "вул. Хрещатик, буд. 22, кв. 5",
        isResolved: true,
      })
      .returning();
    await t.db
      .update(orders)
      .set({ addressId: door!.id, npDeliveryKind: "courier" })
      .where(eq(orders.id, orderId));
    expect((await getShipmentCard(t.db, t.users.manager, orderId))!.blockers).toEqual([]);

    const { calls, api } = fakeNp((method, props) =>
      method === "Address/save" ? [{ Ref: "np-addr-1" }] : HAPPY(method, props),
    );
    await previewShipmentPrice(t.db, t.users.manager, { orderId }, api);
    expect(calls.at(-1)!.props).toMatchObject({ ServiceType: "WarehouseDoors" });

    await createShipment(t.db, t.users.manager, { orderId }, api);
    const save = calls.find((c) => c.method === "Address/save")!;
    expect(save.props).toMatchObject({
      CounterpartyRef: "cp1",
      StreetRef: "street-1",
      BuildingNumber: "22",
      Flat: "5",
    });
    const doc = calls.find((c) => c.method === "InternetDocument/save")!;
    expect(doc.props).toMatchObject({
      ServiceType: "WarehouseDoors",
      CityRecipient: "city-kyiv",
      RecipientAddress: "np-addr-1",
      Recipient: "cp1",
    });
    const [stored] = await t.db
      .select()
      .from(clientAddresses)
      .where(eq(clientAddresses.id, door!.id));
    expect(stored).toMatchObject({
      npRecipientAddressRef: "np-addr-1",
      npRecipientAddressCounterpartyRef: "cp1",
    });

    // Друга накладна тому самому одержувачу: адреса з пам'яті, нового Address.save немає.
    await deleteShipment(t.db, t.users.manager, orderId, api);
    const before = calls.filter((c) => c.method === "Address/save").length;
    await createShipment(t.db, t.users.manager, { orderId }, api);
    expect(calls.filter((c) => c.method === "Address/save")).toHaveLength(before);
    expect(calls.filter((c) => c.method === "InternetDocument/save").at(-1)!.props).toMatchObject({
      RecipientAddress: "np-addr-1",
    });
  });

  it("кур'єр без вулиці з довідника: накладну не створити, причина зрозуміла", async () => {
    const [door] = await t.db
      .insert(clientAddresses)
      .values({
        clientId: t.client.id,
        kind: "np_address",
        npCityRef: "city-kyiv",
        addressText: "вул. Хрещатик, 22",
        isResolved: false,
      })
      .returning();
    await t.db
      .update(orders)
      .set({ addressId: door!.id, npDeliveryKind: "courier" })
      .where(eq(orders.id, orderId));
    const { calls, api } = fakeNp(HAPPY);
    await expect(createShipment(t.db, t.users.manager, { orderId }, api)).rejects.toThrow(
      "вулицю з довідника",
    );
    expect(calls).toHaveLength(0);
  });
});
