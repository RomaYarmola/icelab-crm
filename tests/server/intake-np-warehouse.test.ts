import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  clientAddresses,
  clientContacts,
  clients,
  intakeMessages,
  locations,
  npCities,
  npWarehouses,
  orders,
  profiles,
} from "@/db/schema";
import { loadDraftWarehouse } from "@/server/intake/draft-warehouse";
import { createClientForDraft } from "@/server/intake/new-client";
import {
  chooseWarehouse,
  cityNameVariants,
  saysWarehouseUnclear,
  warehouseNumberInText,
} from "@/server/intake/np-warehouse";
import { processIntakeMessage } from "@/server/intake/process";
import type { ParseResult } from "@/server/intake/schema";
import { describeDraft } from "@/server/intake/telegram-flow";
import { transitionOrder } from "@/server/order-status";
import { updateOrder } from "@/server/orders";
import { makeClient } from "../db/helpers";
import { type OrderTestContext, setupOrderTests } from "./order-helpers";

describe("номер відділення в тексті (D403)", () => {
  it.each([
    ["відправка в Вінницю на 20 відділення", "20"],
    ["Вінниця, відділення № 20", "20"],
    ["Вінниця, відділення 20.", "20"],
    ["Вінниця склад 20", "20"],
    ["НП 20 Вінниця", "20"],
    ["нова пошта №20", "20"],
    ["на 20-те відділення", "20"],
    ["поштомат 5123", "5123"],
    ["Відправка НП\n110кг", null],
    ["відправка нп 30 кг", null],
    ["нова пошта 16мм", null],
    ["відправка на склад 16-го грудня", null],
    ["відправка на склад 16 грудня", null],
    ["відправка на склад 26.12", null],
    ["відправка на склад до 12", null],
    ["відділення 5 або відділення 6", null],
  ])("%s", (text, number) => {
    expect(warehouseNumberInText(text)).toBe(number);
  });

  it("зауваження моделі про знайдене відділення зайве, про інше число ні", () => {
    expect(saysWarehouseUnclear("Відділення неясне, уточніть", "20")).toBe(true);
    expect(saysWarehouseUnclear("Відділення 20 чи 21?", "20")).toBe(false);
    expect(saysWarehouseUnclear("Дата двозначна", "20")).toBe(false);
  });
});

it.each([
  ["вінницю", "вінниця"],
  ["вінниці", "вінниця"],
  ["києві", "київ"],
  ["києва", "київ"],
  ["львові", "львів"],
  ["харкова", "харків"],
  ["миколаєві", "миколаїв"],
  ["одесу", "одеса"],
  ["житомирі", "житомир"],
  ["дніпрі", "дніпро"],
  ["рівному", "рівне"],
  ["чернівцях", "чернівці"],
  ["черкас", "черкаси"],
  ["сумах", "суми"],
  ["умані", "умань"],
  ["кременці", "кременець"],
  ["тернополі", "тернопіль"],
  ["хмельницькому", "хмельницький"],
  ["луцьку", "луцьк"],
  ["білу церкву", "біла церква"],
  ["кривому розі", "кривий ріг"],
  ["івано-франківську", "івано-франківськ"],
  ["кам'янці-подільському", "кам'янець-подільський"],
])("відмінок міста: %s", (text, name) => {
  expect(cityNameVariants(text)).toContain(name);
});

describe("відділення Нової Пошти в чернетці бота (D403)", () => {
  let t: OrderTestContext;
  let kyivId: string;
  let msgNo = 0;
  const VINNYTSIA = "Вінниця, Відділення №20 (до 30 кг): вул. Гетьмана Мазепи, 8а";
  const PHONE = "+380501112233";

  const delivery = (overrides: Partial<ParseResult["delivery"]> = {}): ParseResult["delivery"] => ({
    method: "np",
    np_kind: "warehouse",
    city: "Вінниця",
    np_warehouse_number: "20",
    address: null,
    time_window: null,
    recipient_name: null,
    recipient_phone: null,
    ...overrides,
  });
  const parsed = (overrides: Partial<ParseResult> = {}): ParseResult => ({
    client: { code: null, name_guess: null, confidence: 0.95 },
    order_date: "2034-06-02",
    kg_sold: 30,
    ice_type: "16mm",
    box: { type_code: null, count: null, ownership: null },
    delivery: delivery(),
    payment_hint: "fop",
    comment: null,
    unclear: [],
    ...overrides,
  });
  const client = async (phone: string | null = PHONE) => {
    const row = await makeClient(t.db, { name: "Кафе Тест" });
    if (phone)
      await t.db
        .insert(clientContacts)
        .values({ clientId: row.id, name: "Коваль Олена", phone, isPrimary: true });
    return { ...row, ref: { code: row.code, name_guess: null, confidence: 0.95 } };
  };
  const saved = async (clientId: string, warehouse = "w-vin-20", city = "c-vin", number = "20") =>
    (
      await t.db
        .insert(clientAddresses)
        .values({
          clientId,
          kind: "np_warehouse",
          label: "НП",
          cityText: "Місто",
          npCityRef: city,
          npWarehouseRef: warehouse,
          npWarehouseNumber: number,
          recipientName: "Бондар Іван",
          recipientPhone: "+380671112233",
          isResolved: true,
        })
        .returning()
    )[0]!;
  const addressesOf = (clientId: string) =>
    t.db.select().from(clientAddresses).where(eq(clientAddresses.clientId, clientId));
  const run = async (messageId: string, result: ParseResult) => {
    const outcome = await processIntakeMessage(t.db, messageId, {
      claude: async () => ({
        result,
        usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 },
        model: "m",
      }),
    });
    if (outcome.status !== "drafted") throw new Error(JSON.stringify(outcome));
    return load(outcome.orderId);
  };
  const load = async (id: string) =>
    (await t.db.select().from(orders).where(eq(orders.id, id)))[0]!;
  const draft = async (result: ParseResult, text = "Кафе Тест відправка") => {
    const [message] = await t.db
      .insert(intakeMessages)
      .values({
        telegramChatId: -100,
        telegramMessageId: (msgNo += 1),
        telegramThreadId: 1,
        telegramUserId: 5001,
        locationId: kyivId,
        text,
      })
      .returning();
    const order = await run(message!.id, result);
    return { order, messageId: message!.id };
  };
  const edit = async (messageId: string, result: ParseResult) => {
    await t.db
      .update(intakeMessages)
      .set({ parseStatus: "new" })
      .where(eq(intakeMessages.id, messageId));
    return run(messageId, result);
  };
  const unclear = (order: typeof orders.$inferSelect) =>
    (order.draftPayload as { unclear: string[] }).unclear;

  beforeAll(async () => {
    t = await setupOrderTests();
    kyivId = (await t.db.select().from(locations).where(eq(locations.code, "kyiv")))[0]!.id;
    await t.db
      .update(profiles)
      .set({ telegramUserId: 5001 })
      .where(eq(profiles.id, t.users.manager.id));
    await t.db.insert(npCities).values([
      { ref: "c-vin", nameUa: "Вінниця", areaUa: "Вінницька" },
      { ref: "c-vin-h", nameUa: "Вінницькі Хутори", areaUa: "Вінницька" },
      { ref: "c-riv", nameUa: "Рівне", areaUa: "Рівненська" },
      { ref: "c-riv-l", nameUa: "Рівне (Львівська обл.)", areaUa: "Львівська" },
      { ref: "c-per-m", nameUa: "Первомайськ (Миколаївська", areaUa: "Миколаївська" },
      { ref: "c-per-l", nameUa: "Первомайськ (Луганська обл.)", areaUa: "Луганська" },
    ]);
    const warehouse = (ref: string, cityRef: string, number: string, street: string) => ({
      ref,
      cityRef,
      number,
      nameUa: `Відділення №${number} (до 30 кг): ${street}`,
    });
    await t.db
      .insert(npWarehouses)
      .values([
        warehouse("w-vin-20", "c-vin", "20", "вул. Гетьмана Мазепи, 8а"),
        warehouse("w-vin-1", "c-vin", "1", "вул. Перша, 1"),
        { ...warehouse("w-vin-9", "c-vin", "9", "вул. Закрита, 1"), isActive: false },
        warehouse("w-riv-1", "c-riv", "1", "вул. Друга, 1"),
        warehouse("w-riv-l-1", "c-riv-l", "1", "вул. Третя, 1"),
        warehouse("w-per-m-1", "c-per-m", "1", "вул. А, 1"),
        warehouse("w-per-m-2", "c-per-m", "2", "вул. Б, 1"),
        warehouse("w-per-l-1", "c-per-l", "1", "вул. В, 1"),
      ]);
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });
  beforeEach(async () => {
    await t.db.delete(intakeMessages);
  });

  const choose = (city: string | null, number: string | null, clientId: string | null = null) =>
    chooseWarehouse(t.db, delivery({ city, np_warehouse_number: number }), clientId, null);

  it("один збіг дає відділення, інакше сказано, що саме не знайдено", async () => {
    for (const city of ["Вінниця", "Вінницю", "м. Вінниця", "Вінниця, Вінницька обл."]) {
      expect((await choose(city, "№ 20")).pick?.warehouseRef).toBe("w-vin-20");
    }
    expect((await choose("Рівному", "1")).pick?.warehouseRef).toBe("w-riv-1");
    expect((await choose("Первомайськ", "2")).pick?.warehouseRef).toBe("w-per-m-2");

    expect((await choose("Первомайськ Луганська область", "1")).pick?.warehouseRef).toBe(
      "w-per-l-1",
    );
    expect((await choose("Рівне, Львівська обл.", "1")).pick?.warehouseRef).toBe("w-riv-l-1");

    const note = async (city: string | null, number: string | null) => {
      const choice = await choose(city, number);
      expect(choice.pick).toBeNull();
      return choice.note;
    };
    expect(await note("Вінниця", "999")).toBe(
      "Відділення № 999 немає в довіднику Нової Пошти: Вінниця.",
    );
    expect(await note("Вінниця", "9")).toContain("№ 9 немає");
    expect(await note("Гадюкине", "1")).toBe("Міста «Гадюкине» немає в довіднику Нової Пошти.");
    expect(await note("Первомайськ", "1")).toContain("кількох населених пунктах «Первомайськ»");
    expect(await note("Вінниця", null)).toBe("Не вказано номер відділення Нової Пошти: Вінниця.");
    expect(await note(null, "20")).toBe("Не вказано місто для відділення № 20.");
    expect(await note(null, null)).toBeNull();
  });

  it("приклад Романа: відділення в чернетці, у картку клієнта лише після «Підтвердити»", async () => {
    const c = await client();
    const { order } = await draft(
      parsed({
        client: c.ref,
        delivery: delivery({ city: "Вінницю", np_warehouse_number: null }),
        unclear: ["Відділення неясне, уточніть"],
      }),
      "Кафе Тест 30 кг, відправка в Вінницю на 20 відділення",
    );
    expect(order).toMatchObject({
      deliveryMethod: "np",
      npDeliveryKind: "warehouse",
      addressId: null,
      deliveryText: VINNYTSIA,
      recipientName: "Коваль Олена",
      recipientPhone: PHONE,
    });
    expect(unclear(order)).toEqual([
      "Отримувача не названо: підставлено контакт клієнта (Коваль Олена).",
    ]);
    expect((await describeDraft(t.db, order.id))!.text).toContain(VINNYTSIA);
    expect((await loadDraftWarehouse(t.db, order.id))?.warehouseRef).toBe("w-vin-20");
    expect(await addressesOf(c.id)).toHaveLength(0);

    await transitionOrder(t.db, t.users.manager, order.id, "confirmed");
    const [address, ...others] = await addressesOf(c.id);
    expect(others).toHaveLength(0);
    // Саме цього вимагає ТТН: зіставлена адреса з містом і відділенням.
    expect(address).toMatchObject({
      kind: "np_warehouse",
      npCityRef: "c-vin",
      npWarehouseRef: "w-vin-20",
      npWarehouseNumber: "20",
      isResolved: true,
      recipientName: "Коваль Олена",
      recipientPhone: PHONE,
    });
    expect(await load(order.id)).toMatchObject({
      status: "confirmed",
      addressId: address!.id,
      deliveryText: null,
    });

    // Наступна заявка бере вже збережену адресу, дубля немає.
    const again = await draft(parsed({ client: c.ref }));
    expect(again.order.addressId).toBe(address!.id);
    await transitionOrder(t.db, t.users.manager, again.order.id, "confirmed");
    expect(await addressesOf(c.id)).toHaveLength(1);
  });

  it("невдале підтвердження адреси не лишає", async () => {
    const c = await client(null);
    const { order } = await draft(parsed({ client: c.ref }));
    expect(unclear(order)).toContain("Не вказано телефон отримувача для Нової Пошти.");
    await expect(transitionOrder(t.db, t.users.manager, order.id, "confirmed")).rejects.toThrow(
      "телефон отримувача",
    );
    await t.db
      .update(orders)
      .set({ recipientPhone: PHONE, paymentKind: "unknown" })
      .where(eq(orders.id, order.id));
    await expect(transitionOrder(t.db, t.users.manager, order.id, "confirmed")).rejects.toThrow(
      "спосіб оплати",
    );
    expect(await addressesOf(c.id)).toHaveLength(0);
  });

  it("збережена адреса: отримувач з неї; «12 відділення» без міста впізнаємо за карткою", async () => {
    const c = await client();
    const address = await saved(c.id);
    const full = await draft(parsed({ client: c.ref }));
    expect(full.order).toMatchObject({
      addressId: address.id,
      recipientName: "Бондар Іван",
      recipientPhone: "+380671112233",
    });
    expect(unclear(full.order)).toEqual([]);
    const short = await draft(
      parsed({
        client: c.ref,
        delivery: delivery({ city: null }),
        unclear: ["Місто відділення не вказано"],
      }),
    );
    expect(short.order.addressId).toBe(address.id);
    expect(unclear(short.order)).toEqual([]);

    await saved(c.id);
    const twice = await draft(parsed({ client: c.ref }));
    expect(twice.order.addressId).toBeNull();
    expect(unclear(twice.order).join()).toContain("кілька адрес на відділення № 20");
  });

  it("«доставка на склад» і далі власна доставка, без відділення", async () => {
    const c = await client();
    const { order } = await draft(
      parsed({
        client: c.ref,
        delivery: delivery({
          method: "our_delivery",
          np_kind: null,
          city: null,
          np_warehouse_number: null,
        }),
      }),
      "Кафе Тест 30кг доставка на склад",
    );
    expect(order).toMatchObject({ deliveryMethod: "our_delivery", addressId: null });
    expect(await loadDraftWarehouse(t.db, order.id)).toBeNull();
    expect(unclear(order)).toEqual([]);
  });

  it("правка повідомлення міняє відділення бота, але не вибір менеджера", async () => {
    const c = await client();
    const address = await saved(c.id);
    const toOne = parsed({ client: c.ref, delivery: delivery({ np_warehouse_number: "1" }) });

    const bots = await draft(parsed({ client: c.ref }));
    expect(bots.order.addressId).toBe(address.id);
    const moved = await edit(bots.messageId, toOne);
    expect(moved.addressId).toBeNull();
    expect(moved.deliveryText).toContain("Вінниця, Відділення №1 ");
    expect(moved.recipientPhone).toBe(PHONE);
    const back = await edit(bots.messageId, parsed({ client: c.ref }));
    expect(back).toMatchObject({
      addressId: address.id,
      deliveryText: VINNYTSIA,
      recipientName: "Бондар Іван",
      recipientPhone: "+380671112233",
    });

    const chosen = await draft(toOne);
    await updateOrder(t.db, t.users.manager, chosen.order.id, { addressId: address.id });
    const kept = await edit(chosen.messageId, { ...toOne, kg_sold: 35 });
    expect(kept).toMatchObject({ addressId: address.id, kgSold: "35.000" });
    expect(kept.recipientName).toBe("Бондар Іван");
  });

  it("телефон, який вписав менеджер, правка повідомлення не затирає", async () => {
    const c = await client();
    const { order, messageId } = await draft(
      parsed({ client: c.ref, delivery: delivery({ city: null, np_warehouse_number: null }) }),
    );
    await updateOrder(t.db, t.users.manager, order.id, { recipientPhone: "+380509998877" });
    const after = await edit(messageId, parsed({ client: c.ref }));
    expect(after).toMatchObject({ deliveryText: VINNYTSIA, recipientPhone: "+380509998877" });
  });

  it("новий клієнт із чернетки отримує зіставлену адресу", async () => {
    const { order } = await draft(
      parsed({
        client: { code: null, name_guess: "Новий бар", confidence: 0.2 },
        delivery: delivery({ recipient_name: "Коваль Олена", recipient_phone: "0501112233" }),
      }),
    );
    const [application] = await t.db.select().from(clients).where(eq(clients.id, t.client.id));
    const created = await createClientForDraft(
      t.db,
      t.users.manager,
      order.id,
      { name: "Новий бар", applicationId: application!.applicationId },
      { saveAddress: true },
    );
    const [address] = await addressesOf(created.id);
    expect(address).toMatchObject({ npWarehouseRef: "w-vin-20", isResolved: true });
    expect((await load(order.id)).addressId).toBe(address!.id);
  });
});
