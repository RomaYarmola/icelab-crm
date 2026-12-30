import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  boxTypes,
  clientAddresses,
  clients,
  intakeMessages,
  locations,
  orderItems,
  orders,
  profiles,
} from "@/db/schema";
import { ClaudeError, type ClaudeRequest } from "@/server/intake/claude";
import {
  ADDRESS_KEPT_NOTE,
  DELIVERY_PRICE_SKIPPED_NOTE,
  KG_TO_PRODUCE_GONE_NOTE,
} from "@/server/intake/edit";
import { NOT_DRAFT_NOTE } from "@/server/intake/process";
import { describeDay } from "@/server/intake/prompt";
import type { ParseResult } from "@/server/intake/schema";
import { callbackData, handleCallback, processAndReply } from "@/server/intake/telegram-flow";
import { transitionOrder } from "@/server/order-status";
import { updateOrder } from "@/server/orders";
import { setTelegramSettings } from "@/server/telegram/settings";
import { handleUpdate } from "@/server/telegram/updates";
import { type OrderTestContext, setupOrderTests } from "./order-helpers";

const GROUP = -1002222222222;
const TOPIC = 33;
const MANAGER = 5001;
const OTHERS = "Інші замовлення з цього повідомлення";

type Sent = { chatId: number; text: string };

/**
 * Змінене в групі повідомлення (П9, D145): подія `edited_message` проходить той самий шлях, що в
 * роботі (`handleUpdate`, потім розбір, як у webhook).
 */
describe("змінене повідомлення заявки через подію Telegram (D145)", () => {
  let t: OrderTestContext;
  let kyivId: string;
  let clientCode: string;
  let mini: string;
  let msgNo = 7000;
  const sent: Sent[] = [];
  const requests: ClaudeRequest[] = [];
  const deps = {
    send: async (p: Sent) => {
      sent.push(p);
    },
    edit: async () => undefined,
    answer: async () => undefined,
  };

  type Delivery = ParseResult["delivery"];
  const delivery = (overrides: Partial<Delivery> = {}): Delivery => ({
    method: "our_delivery",
    city: "Київ",
    np_warehouse_number: null,
    address: "вул. Перша, 1",
    time_window: null,
    recipient_name: null,
    recipient_phone: null,
    ...overrides,
  });
  const parsed = (overrides: Partial<ParseResult> = {}): ParseResult => ({
    client: { code: clientCode, name_guess: null, confidence: 0.9 },
    order_date: "2034-07-03",
    kg_sold: 40,
    ice_type: "16mm",
    box: { type_code: null, count: null, ownership: null },
    delivery: delivery(),
    payment_hint: "fop",
    comment: null,
    unclear: [],
    ...overrides,
  });
  const unknownClient = { code: null, name_guess: "Новий бар", confidence: 0.3 };
  const claude = (result: ParseResult) => async (request: ClaudeRequest) => {
    requests.push(request);
    return {
      result,
      usage: { inputTokens: 100, outputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0 },
      model: "m",
    };
  };

  const message = async (createdAt?: Date) =>
    (
      await t.db
        .insert(intakeMessages)
        .values({
          telegramChatId: GROUP,
          telegramMessageId: (msgNo += 1),
          telegramThreadId: TOPIC,
          telegramUserId: MANAGER,
          locationId: kyivId,
          text: "заявка",
          ...(createdAt ? { createdAt } : {}),
        })
        .returning()
    )[0]!;
  const draft = async (result = parsed(), createdAt?: Date) => {
    const row = await message(createdAt);
    const outcome = await processAndReply(t.db, row.id, { ...deps, claude: claude(result) });
    if (outcome.status !== "drafted") throw new Error(`очікувалась чернетка, є ${outcome.status}`);
    sent.length = 0;
    requests.length = 0;
    return { row, orderId: outcome.orderId, extraOrderIds: outcome.extraOrderIds };
  };
  type Row = Awaited<ReturnType<typeof message>>;
  const telegramEdit = (row: Row, text: string) =>
    handleUpdate(
      t.db,
      {
        update_id: 1,
        edited_message: {
          message_id: row.telegramMessageId!,
          chat: { id: GROUP, type: "supergroup" },
          message_thread_id: TOPIC,
          from: { id: MANAGER },
          text,
        },
      },
      deps,
    );
  let version = 0;
  /** Правка в Telegram і розбір нового тексту, як це робить webhook. */
  const editMessage = async (row: Row, result: ParseResult) => {
    const event = await telegramEdit(row, `заявка, правка ${(version += 1)}`);
    expect(event).toEqual({ kind: "updated", id: row.id });
    return processAndReply(t.db, row.id, { ...deps, claude: claude(result) });
  };

  const press = (orderId: string, action: "confirm" | "reject") =>
    handleCallback(
      t.db,
      {
        id: "cb",
        from: { id: MANAGER },
        data: callbackData(orderId, action),
        message: { message_id: 1, chat: { id: GROUP }, message_thread_id: TOPIC },
      },
      deps,
    );

  const orderOf = async (id: string) =>
    (await t.db.select().from(orders).where(eq(orders.id, id)))[0]!;
  const messageOf = async (id: string) =>
    (await t.db.select().from(intakeMessages).where(eq(intakeMessages.id, id)))[0]!;
  const itemsOf = async (orderId: string, kind: "ice" | "box_sale" | "other" | "delivery") =>
    t.db
      .select()
      .from(orderItems)
      .where(and(eq(orderItems.orderId, orderId), eq(orderItems.kind, kind)));
  const notesOf = async (orderId: string) =>
    ((await orderOf(orderId)).draftPayload as { unclear: string[] }).unclear;

  beforeAll(async () => {
    t = await setupOrderTests();
    kyivId = (await t.db.select().from(locations).where(eq(locations.code, "kyiv")))[0]!.id;
    clientCode = (await t.db.select().from(clients).where(eq(clients.id, t.client.id)))[0]!.code;
    mini = (await t.db.select().from(boxTypes).where(eq(boxTypes.code, "mini_9")))[0]!.id;
    await t.db
      .update(profiles)
      .set({ telegramUserId: MANAGER })
      .where(eq(profiles.id, t.users.manager.id));
    await setTelegramSettings(t.db, null, { groupChatId: GROUP, topicKyiv: TOPIC });
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });
  beforeEach(() => {
    sent.length = 0;
    requests.length = 0;
  });

  it("правка вже розібраної заявки змінює ту саму чернетку; токени й вартість додаються", async () => {
    const { row, orderId } = await draft();
    const count = (await t.db.select().from(orders)).length;
    const first = await messageOf(row.id);
    const outcome = await editMessage(row, parsed({ kg_sold: 55 }));
    expect(outcome).toMatchObject({ status: "drafted", updated: true, orderId });
    expect((await orderOf(orderId)).kgSold).toBe("55.000");
    expect((await t.db.select().from(orders)).length).toBe(count);
    expect(sent[0]!.text.startsWith("Чернетку оновлено за зміненим повідомленням.")).toBe(true);
    const saved = await messageOf(row.id);
    expect(saved).toMatchObject({ parseStatus: "parsed", parseError: null, orderId });
    expect(saved.tokensIn).toBe(first.tokensIn! * 2);
    expect(saved.tokensOut).toBe(first.tokensOut! * 2);
    expect(Number(saved.costUsd)).toBeCloseTo(Number(first.costUsd) * 2, 5);
  });

  it("той самий текст удруге не розбираємо", async () => {
    const { row } = await draft();
    expect(await telegramEdit(row, "заявка")).toEqual({
      kind: "ignored",
      reason: "текст не змінився",
    });
    expect((await messageOf(row.id)).parseStatus).toBe("parsed");
  });

  it("запаковане й відхилене не чіпаємо: новий текст і причина лише в заявці", async () => {
    for (const action of ["confirm", "reject"] as const) {
      const { row, orderId } = await draft(parsed({ delivery: delivery({ method: "pickup" }) }));
      await press(orderId, action);
      // Підтверджене, ще не запаковане, дає поправку з кнопкою (D406): див. intake-correction.
      if (action === "confirm") await transitionOrder(t.db, t.users.owner, orderId, "packed");
      const before = await orderOf(orderId);
      const status = (await messageOf(row.id)).parseStatus;
      sent.length = 0;
      expect(await telegramEdit(row, "заявка, уже пізно")).toEqual({
        kind: "ignored",
        reason: NOT_DRAFT_NOTE,
      });
      expect(await messageOf(row.id), action).toMatchObject({
        text: "заявка, уже пізно",
        parseStatus: status,
        parseError: NOT_DRAFT_NOTE,
      });
      // Менеджер дізнається, що правку не застосовано (D272).
      expect(sent, action).toHaveLength(1);
      expect(sent[0]!.text, action).toContain("не застосовано");
      expect(sent[0]!.text, action).toContain(
        action === "confirm" ? `/orders/${orderId}` : "/orders/new",
      );
      expect(sent[0]!.text, action).toContain(action === "confirm" ? "підтверджене" : "відхилено");
      // Той самий текст удруге (повтор події) відповіді не дає.
      await telegramEdit(row, "заявка, уже пізно");
      expect(sent, action).toHaveLength(1);
      expect(await orderOf(orderId)).toEqual(before);
    }
  });

  it("переписує лише те, що змінилось у повідомленні: виправлене менеджером лишається", async () => {
    const { row, orderId } = await draft(parsed({ payment_hint: null }));
    await updateOrder(t.db, t.users.manager, orderId, {
      orderDate: "2034-07-10",
      timeWindow: "10-12",
      recipientName: "Отримувач",
      recipientPhone: "+380501112233",
      comment: "подзвонити заздалегідь",
      deliveryText: "двір, другий під'їзд",
      boxTypeId: mini,
      boxCount: 2,
      deliveryPrice: 200,
      paymentKind: "cash",
    });
    await editMessage(row, parsed({ payment_hint: null, kg_sold: 55 }));
    expect(await orderOf(orderId)).toMatchObject({
      kgSold: "55.000",
      orderDate: "2034-07-10",
      timeWindow: "10-12",
      recipientName: "Отримувач",
      recipientPhone: "+380501112233",
      comment: "подзвонити заздалегідь",
      deliveryText: "двір, другий під'їзд",
      boxTypeId: mini,
      boxCount: 2,
      paymentKind: "cash",
    });
    expect(await itemsOf(orderId, "delivery")).toMatchObject([{ price: "200.00" }]);
    // А те, що в повідомленні таки змінилось, замінює значення менеджера.
    await editMessage(
      row,
      parsed({ payment_hint: null, kg_sold: 55, order_date: "2034-07-05", comment: "з черги" }),
    );
    expect(await orderOf(orderId)).toMatchObject({
      orderDate: "2034-07-05",
      comment: "з черги",
      timeWindow: "10-12",
    });
  });

  it("бокси на продаж, азот, доставка й «виготовити»: зміни й зникнення доходять у чернетку", async () => {
    const full = (qty: number) =>
      parsed({
        kg_sold: 10,
        kg_to_produce: 10 + qty,
        box_sales: [{ type_code: "mini_9", count: qty }],
        extra_products: [{ product_code: "nitrogen", qty }],
        delivery_price: qty * 100,
      });
    const { row, orderId } = await draft(full(2));
    await editMessage(row, full(3));
    expect((await orderOf(orderId)).kgToProduce).toBe("13.000");
    expect(await itemsOf(orderId, "box_sale")).toMatchObject([{ qty: "3.000" }]);
    expect(await itemsOf(orderId, "other")).toMatchObject([{ qty: "3.000" }]);
    expect(await itemsOf(orderId, "delivery")).toMatchObject([{ price: "300.00" }]);

    await editMessage(row, parsed({ kg_sold: 10 }));
    expect(await itemsOf(orderId, "box_sale")).toEqual([]);
    expect(await itemsOf(orderId, "other")).toEqual([]);
    expect(await itemsOf(orderId, "delivery")).toEqual([]);
    expect((await orderOf(orderId)).kgToProduce).toBe("13.000");
    expect(await notesOf(orderId)).toContain(KG_TO_PRODUCE_GONE_NOTE);
  });

  it("платна доставка: з переходом на самовивіз знімається; у вибраний у CRM самовивіз не додається", async () => {
    const priced = parsed({ delivery_price: 300 });
    const first = await draft(priced);
    await editMessage(
      first.row,
      parsed({ delivery_price: 300, delivery: delivery({ method: "pickup" }) }),
    );
    expect((await orderOf(first.orderId)).deliveryMethod).toBe("pickup");
    expect(await itemsOf(first.orderId, "delivery")).toEqual([]);

    const second = await draft(priced);
    await updateOrder(t.db, t.users.manager, second.orderId, { deliveryMethod: "pickup" });
    const outcome = await editMessage(second.row, parsed({ delivery_price: 350 }));
    expect(outcome.status).toBe("drafted");
    expect((await orderOf(second.orderId)).deliveryMethod).toBe("pickup");
    expect(await itemsOf(second.orderId, "delivery")).toEqual([]);
    expect(await notesOf(second.orderId)).toContain(DELIVERY_PRICE_SKIPPED_NOTE);
  });

  it("збережену адресу менеджера лишаємо, а про зміну доставки в тексті попереджаємо", async () => {
    const [address] = await t.db
      .insert(clientAddresses)
      .values({ clientId: t.client.id, kind: "delivery", cityText: "Київ", addressText: "вул. Б" })
      .returning();
    const { row, orderId } = await draft();
    await updateOrder(t.db, t.users.manager, orderId, { addressId: address!.id });
    await editMessage(row, parsed({ kg_sold: 55 }));
    expect(await notesOf(orderId)).not.toContain(ADDRESS_KEPT_NOTE);
    await editMessage(
      row,
      parsed({ kg_sold: 55, delivery: delivery({ address: "вул. Друга, 2" }) }),
    );
    expect(await orderOf(orderId)).toMatchObject({
      addressId: address!.id,
      deliveryText: "Київ, вул. Друга, 2",
    });
    expect(await notesOf(orderId)).toContain(ADDRESS_KEPT_NOTE);
    expect(sent.at(-1)!.text).toContain(ADDRESS_KEPT_NOTE);
  });

  it("ціна нового клієнта: нова з тексту замінює стару, прибрана чи при знайденому клієнті знімається", async () => {
    const priced = (price: number | null) => parsed({ client: unknownClient, price_per_kg: price });
    const { row, orderId } = await draft(priced(80));
    await editMessage(row, priced(90));
    expect((await orderOf(orderId)).priceManual).toBe(true);
    expect(await itemsOf(orderId, "ice")).toMatchObject([{ price: "90.00" }]);
    await editMessage(row, priced(null));
    expect((await orderOf(orderId)).priceManual).toBe(false);

    const other = await draft(priced(80));
    await editMessage(other.row, parsed({ price_per_kg: 80 }));
    expect(await orderOf(other.orderId)).toMatchObject({
      clientId: t.client.id,
      priceManual: false,
    });
    expect(await itemsOf(other.orderId, "ice")).toMatchObject([{ price: "75.00" }]);
  });

  it("дата без числа в тексті рахується від дня повідомлення, а не дня правки (ТЗ 8.3)", async () => {
    const created = new Date("2034-06-20T09:00:00Z");
    const { row, orderId } = await draft(parsed({ order_date: null }), created);
    expect((await orderOf(orderId)).orderDate).toBe("2034-06-20");
    await editMessage(row, parsed({ order_date: null, kg_sold: 55 }));
    expect((await orderOf(orderId)).orderDate).toBe("2034-06-20");
    expect(requests.at(-1)!.user).toContain(describeDay("2034-06-20"));
  });

  it("дата, що вже минула: чернетка просить перевірити день і рік (D434)", async () => {
    const day = new Date("2026-12-30T10:00:00Z");
    const past = await draft(parsed({ order_date: "2026-01-02" }), day);
    expect((await notesOf(past.orderId)).join(" ")).toContain("02.01.2026 вже минула");
    for (const orderDate of ["2026-12-30", "2027-01-02"]) {
      const { orderId } = await draft(parsed({ order_date: orderDate }), day);
      expect((await notesOf(orderId)).join(" "), orderDate).not.toContain("минула");
    }
  });

  it("кілька днів: «фактично» й бокси на продаж лишаються лише в першому замовленні", async () => {
    const { orderId, extraOrderIds } = await draft(
      parsed({
        kg_sold: 25,
        kg_to_produce: 27,
        box_sales: [{ type_code: "mini_9", count: 2 }],
        additional_days: [{ order_date: "2034-07-05", kg_sold: 40 }],
      }),
    );
    expect((await orderOf(orderId)).kgToProduce).toBe("27.000");
    expect(await itemsOf(orderId, "box_sale")).toHaveLength(1);
    const extra = await orderOf(extraOrderIds[0]!);
    expect(extra).toMatchObject({ kgSold: "40.000", kgToProduce: "40.000" });
    expect(await itemsOf(extra.id, "box_sale")).toHaveLength(0);
    expect((extra.draftPayload as { unclear: string[] }).unclear.join()).toContain(
      "лише в перше замовлення",
    );
  });

  it("кілька днів у повідомленні: оновлюється перша чернетка, про інші попереджаємо", async () => {
    const days = (first: number) =>
      parsed({ kg_sold: first, additional_days: [{ order_date: "2034-07-05", kg_sold: 6 }] });
    const { row, orderId, extraOrderIds } = await draft(days(4));
    const count = (await t.db.select().from(orders)).length;
    await editMessage(row, days(8));
    expect((await orderOf(orderId)).kgSold).toBe("8.000");
    expect((await orderOf(extraOrderIds[0]!)).kgSold).toBe("6.000");
    expect((await t.db.select().from(orders)).length).toBe(count);
    const second = (await orderOf(extraOrderIds[0]!)).number;
    const note = `${OTHERS} не змінено: № ${second} на 05.07.2034, 6 кг (чернетка). Якщо треба, змініть у CRM.`;
    expect(await notesOf(orderId)).toContain(note);
    expect(sent[0]!.text).toContain(note);
  });

  it("інший день уже підтверджений: у відповіді його номер і стан (D273)", async () => {
    const days = (second: number) =>
      parsed({
        delivery: delivery({ method: "pickup" }),
        kg_sold: 4,
        additional_days: [{ order_date: "2034-07-05", kg_sold: second }],
      });
    const { row, orderId, extraOrderIds } = await draft(days(6));
    await press(extraOrderIds[0]!, "confirm");
    sent.length = 0;
    await editMessage(row, days(8));
    const second = await orderOf(extraOrderIds[0]!);
    expect(second).toMatchObject({ status: "confirmed", kgSold: "6.000" });
    const note = `${OTHERS} не змінено: № ${second.number} на 05.07.2034, 6 кг (підтверджено). Якщо треба, змініть у CRM.`;
    expect(await notesOf(orderId)).toContain(note);
    expect(sent[0]!.text).toContain(note);
  });

  it("перший день підтверджений: відповідь називає й інші замовлення, крім відхилених (D273)", async () => {
    const days = parsed({
      delivery: delivery({ method: "pickup" }),
      kg_sold: 4,
      additional_days: [
        { order_date: "2034-07-05", kg_sold: 6 },
        { order_date: "2034-07-07", kg_sold: 9 },
      ],
    });
    const { row, orderId, extraOrderIds } = await draft(days);
    await press(orderId, "confirm");
    await press(extraOrderIds[1]!, "reject");
    sent.length = 0;
    await telegramEdit(row, "заявка, понеділок інший");
    const second = (await orderOf(extraOrderIds[0]!)).number;
    const rejected = (await orderOf(extraOrderIds[1]!)).number;
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toContain("вже підтверджене");
    expect(sent[0]!.text).toContain(
      `${OTHERS} теж не змінено: № ${second} на 05.07.2034, 6 кг (чернетка).`,
    );
    expect(sent[0]!.text).not.toContain(`№ ${rejected}`);
  });

  it("правка додала день: для нього нова чернетка з кнопками, повтор правки другої не створює (D271)", async () => {
    const { row, orderId } = await draft(parsed({ client: unknownClient }));
    // Клієнта вибрав менеджер: доданий день дістає того самого.
    await updateOrder(t.db, t.users.manager, orderId, { clientId: t.client.id });
    const two = (first: number) =>
      parsed({
        client: unknownClient,
        kg_sold: first,
        additional_days: [{ order_date: "2034-07-05", kg_sold: 6 }],
      });
    const outcome = await editMessage(row, two(40));
    if (outcome.status !== "drafted") throw new Error("очікувалась чернетка");
    expect(outcome.extraOrderIds).toHaveLength(1);
    expect(await orderOf(outcome.extraOrderIds[0]!)).toMatchObject({
      orderDate: "2034-07-05",
      kgSold: "6.000",
      status: "draft",
      clientId: t.client.id,
      telegramMessageId: row.telegramMessageId,
    });
    expect(sent).toHaveLength(2);
    expect(sent[1]!.text).toContain("Чернетка №");
    // Інших замовлень до цієї правки не було: перевіряти нема чого.
    expect((await notesOf(orderId)).join(" ")).not.toContain(OTHERS);

    const count = (await t.db.select().from(orders)).length;
    const again = await editMessage(row, two(44));
    expect(again).toMatchObject({ status: "drafted", extraOrderIds: [] });
    expect((await t.db.select().from(orders)).length).toBe(count);
    expect((await notesOf(orderId)).join(" ")).toContain(OTHERS);
  });

  it("правка змінила дату іншого дня: нової чернетки немає; відхилений день не повертається", async () => {
    const second = (date: string) =>
      parsed({ kg_sold: 4, additional_days: [{ order_date: date, kg_sold: 6 }] });
    const { row, extraOrderIds } = await draft(second("2034-07-05"));
    const count = (await t.db.select().from(orders)).length;
    expect(await editMessage(row, second("2034-07-06"))).toMatchObject({ extraOrderIds: [] });
    await t.db
      .update(orders)
      .set({ deletedAt: new Date() })
      .where(eq(orders.id, extraOrderIds[0]!));
    expect(await editMessage(row, second("2034-07-05"))).toMatchObject({ extraOrderIds: [] });
    expect((await t.db.select().from(orders)).length).toBe(count);
  });

  it("правка дописала день перед наявним: наявна чернетка переходить на нього, решта створюється", async () => {
    const { row, orderId } = await draft(parsed({ order_date: "2034-07-07", kg_sold: 6 }));
    const outcome = await editMessage(
      row,
      parsed({
        order_date: "2034-07-05",
        kg_sold: 4,
        additional_days: [{ order_date: "2034-07-07", kg_sold: 6 }],
      }),
    );
    if (outcome.status !== "drafted") throw new Error("очікувалась чернетка");
    expect(await orderOf(orderId)).toMatchObject({ orderDate: "2034-07-05", kgSold: "4.000" });
    expect(outcome.extraOrderIds).toHaveLength(1);
    expect(await orderOf(outcome.extraOrderIds[0]!)).toMatchObject({
      orderDate: "2034-07-07",
      kgSold: "6.000",
    });
  });

  it("правку не вдалось розібрати: відповідь веде в наявну чернетку; наступна правка її оновлює", async () => {
    const { row, orderId } = await draft();
    await telegramEdit(row, "заявка, нечитабельна правка");
    const failed = await processAndReply(t.db, row.id, {
      ...deps,
      claude: async () => {
        throw new ClaudeError("Немає зв'язку з Claude.", { isNetwork: true });
      },
    });
    expect(failed.status).toBe("failed");
    expect(sent[0]!.text).toContain("лишилась без змін");
    expect(sent[0]!.text).toContain(`/orders/${orderId}/edit`);
    expect(sent[0]!.text).not.toContain("/orders/new");
    expect((await orderOf(orderId)).kgSold).toBe("40.000");
    const outcome = await editMessage(row, parsed({ kg_sold: 55 }));
    expect(outcome).toMatchObject({ status: "drafted", updated: true, orderId });
    expect((await orderOf(orderId)).kgSold).toBe("55.000");
  });

  it("чернетка без запису про попередній розбір: переписується все, що названо в тексті", async () => {
    const { row, orderId } = await draft();
    const { parsed: _base, ...payload } = (await orderOf(orderId)).draftPayload as Record<
      string,
      unknown
    >;
    void _base;
    await t.db.update(orders).set({ draftPayload: payload }).where(eq(orders.id, orderId));
    await updateOrder(t.db, t.users.manager, orderId, { kgSold: 33, deliveryPrice: 150 });
    await editMessage(row, parsed({ kg_sold: 55 }));
    expect((await orderOf(orderId)).kgSold).toBe("55.000");
    // Доставку в тексті не названо: додану менеджером не знімаємо.
    expect(await itemsOf(orderId, "delivery")).toMatchObject([{ price: "150.00" }]);
  });
});
