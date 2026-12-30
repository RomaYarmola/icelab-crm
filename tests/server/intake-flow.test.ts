import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as retryPost } from "@/app/api/cron/intake-retry/route";
import {
  clientAddresses,
  clients,
  intakeMessages,
  locations,
  orderStatusHistory,
  orders,
  profiles,
  settings,
} from "@/db/schema";
import { ClaudeError } from "@/server/intake/claude";
import { LIMIT_EDIT_NOTE } from "@/server/intake/process";
import type { ParseResult } from "@/server/intake/schema";
import {
  callbackData,
  describeDraft,
  draftButtons,
  handleCallback,
  parseCallbackData,
  processAndReply,
  retryStuckMessage,
} from "@/server/intake/telegram-flow";
import { updateOrder } from "@/server/orders";
import { handleUpdate } from "@/server/telegram/updates";
import { makeClient } from "../db/helpers";
import { type OrderTestContext, setupOrderTests } from "./order-helpers";

type Sent = {
  chatId: number;
  text: string;
  threadId?: number;
  buttons?: { text: string; callbackData?: string; url?: string }[][];
};

describe("чернетка в Telegram: відповідь бота й кнопки (B11, PR 3)", () => {
  let t: OrderTestContext;
  let kyivId: string;
  let clientCode: string;
  let msgNo = 5000;
  const sent: Sent[] = [];
  const edited: { chatId: number; messageId: number; text: string }[] = [];
  const answers: { callbackQueryId: string; text?: string }[] = [];
  const deps = {
    send: async (p: Sent) => {
      sent.push(p);
    },
    edit: async (p: { chatId: number; messageId: number; text: string }) => {
      edited.push(p);
    },
    answer: async (p: { callbackQueryId: string; text?: string }) => {
      answers.push(p);
    },
  };

  const parsed = (overrides: Partial<ParseResult> = {}): ParseResult => ({
    client: { code: clientCode, name_guess: null, confidence: 0.9 },
    order_date: "2034-07-03",
    kg_sold: 40,
    ice_type: "16mm",
    box: { type_code: null, count: null, ownership: null },
    delivery: {
      method: "pickup",
      city: null,
      np_warehouse_number: null,
      address: null,
      time_window: null,
      recipient_name: null,
      recipient_phone: null,
    },
    payment_hint: "fop",
    comment: null,
    unclear: [],
    ...overrides,
  });
  /** Щойно заведений клієнт: для поля `client` у результаті розбору. */
  const newcomer = async () => {
    const card = await makeClient(t.db, { name: "Новачок" });
    return { code: card.code, name_guess: null, confidence: 0.9 };
  };
  const claude = (result: ParseResult) => async () => ({
    result,
    usage: { inputTokens: 100, outputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0 },
    model: "m",
  });
  const message = async (text = "Кафе завтра 40 кг", telegramUserId = 5001) =>
    (
      await t.db
        .insert(intakeMessages)
        .values({
          telegramChatId: -900,
          telegramMessageId: (msgNo += 1),
          telegramThreadId: 7,
          telegramUserId,
          locationId: kyivId,
          text,
        })
        .returning()
    )[0]!;
  const draft = async (result = parsed()) => {
    const row = await message();
    const outcome = await processAndReply(t.db, row.id, { ...deps, claude: claude(result) });
    if (outcome.status !== "drafted") throw new Error(`очікувалась чернетка, є ${outcome.status}`);
    return { row, orderId: outcome.orderId, number: outcome.number };
  };
  const callback = (data: string, from = 5001, id = "cb1") => ({
    id,
    from: { id: from },
    data,
    message: { message_id: 321, chat: { id: -900 }, message_thread_id: 7 },
  });
  const orderOf = async (id: string) =>
    (await t.db.select().from(orders).where(eq(orders.id, id)))[0]!;
  const reset = () => {
    sent.length = 0;
    edited.length = 0;
    answers.length = 0;
  };

  beforeAll(async () => {
    t = await setupOrderTests();
    kyivId = (await t.db.select().from(locations).where(eq(locations.code, "kyiv")))[0]!.id;
    clientCode = (await t.db.select().from(clients).where(eq(clients.id, t.client.id)))[0]!.code;
    await t.db
      .update(profiles)
      .set({ telegramUserId: 5001 })
      .where(eq(profiles.id, t.users.manager.id));
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });

  it("дані кнопок: до 64 байт, розбір лише правильного формату", () => {
    const id = "123e4567-e89b-42d3-a456-426614174000";
    for (const action of ["confirm", "edit", "reject"] as const) {
      expect(Buffer.byteLength(callbackData(id, action))).toBeLessThanOrEqual(64);
      expect(parseCallbackData(callbackData(id, action))).toEqual({ orderId: id, action });
    }
    for (const bad of ["", "ord:x:confirm", `ord:${id}:delete`, `xyz:${id}:confirm`, undefined]) {
      expect(parseCallbackData(bad as string | undefined), String(bad)).toBeNull();
    }
    expect(draftButtons(id, false)[0]!.map((b) => b.text)).toEqual([
      "Підтвердити",
      "Виправити",
      "Відхилити",
    ]);
    expect(draftButtons(id, true)[0]!.map((b) => b.text)).toEqual(["Виправити", "Відхилити"]);
  });

  it("повідомлення в топік заявки без цитати: номер, клієнт, кг, лід, дата й три кнопки", async () => {
    reset();
    const { orderId } = await draft();
    expect(sent).toHaveLength(1);
    const reply = sent[0]!;
    expect(reply).toMatchObject({
      chatId: -900,
      threadId: 7,
    });
    expect(reply.text).toMatch(
      /^Чернетка № \d+: Кафе Тест, 40 кг, 16 мм, Самовивіз|доставка: самовивіз/,
    );
    expect(reply.text).toContain("03.07.2034");
    expect(reply.buttons![0]!.map((b) => b.callbackData)).toEqual([
      callbackData(orderId, "confirm"),
      callbackData(orderId, "edit"),
      callbackData(orderId, "reject"),
    ]);
    const described = await describeDraft(t.db, orderId);
    expect(described).toMatchObject({ isPlaceholder: false });
  });

  it("клієнта не визначено: без кнопки «Підтвердити», у тексті чому", async () => {
    reset();
    const row = await message();
    await processAndReply(t.db, row.id, {
      ...deps,
      claude: claude(
        parsed({ client: { code: null, name_guess: "Невідомий бар", confidence: 0.3 } }),
      ),
    });
    const reply = sent[0]!;
    expect(reply.text).toContain("Клієнта не визначено: «Невідомий бар»");
    expect(reply.buttons![0]!.map((b) => b.text)).toEqual(["Виправити", "Відхилити"]);
  });

  it("помилка розбору: повідомлення з посиланням на нове замовлення, чернетки немає; нічого не пишемо для пропущених", async () => {
    reset();
    const failing = await message();
    const outcome = await processAndReply(t.db, failing.id, {
      ...deps,
      claude: async () => {
        throw new ClaudeError("Немає зв'язку з Claude. Спробуйте ще раз.", { isNetwork: true });
      },
    });
    expect(outcome.status).toBe("failed");
    expect(sent[0]!.text).toContain("Не зміг розібрати, створіть замовлення в CRM:");
    expect(sent[0]!.text).toContain("/orders/new");
    expect(sent[0]!.buttons).toBeUndefined();
    reset();
    const stranger = await message("текст", 424242);
    expect(
      (await processAndReply(t.db, stranger.id, { ...deps, claude: claude(parsed()) })).status,
    ).toBe("skipped");
    expect(sent).toHaveLength(0);
  });

  it("збій відправки в Telegram не ламає приймання: чернетка створена", async () => {
    const row = await message();
    const outcome = await processAndReply(t.db, row.id, {
      claude: claude(parsed()),
      send: async () => {
        throw new Error("Forbidden: bot was kicked");
      },
    });
    expect(outcome.status).toBe("drafted");
  });

  it("«Підтвердити» не з списку підтверджувачів (D151): відмова, чернетка лишається", async () => {
    reset();
    const { orderId } = await draft();
    const { setConfirmer } = await import("@/server/intake/confirmers");
    await setConfirmer(t.db, t.users.owner, t.users.owner.id, true);
    const outcome = await handleCallback(t.db, callback(callbackData(orderId, "confirm")), deps);
    expect(outcome).toEqual({ kind: "denied" });
    expect(answers.at(-1)!.text).toBe("Підтверджувати заявки можуть лише призначені люди.");
    expect((await orderOf(orderId)).status).toBe("draft");
    await setConfirmer(t.db, t.users.owner, t.users.owner.id, false);
  });

  it("«Підтвердити»: замовлення підтверджено, повідомлення змінено, заявка «підтверджено», повторне натискання нічого не міняє", async () => {
    reset();
    const { row, orderId, number } = await draft();
    const outcome = await handleCallback(t.db, callback(callbackData(orderId, "confirm")), deps);
    expect(outcome).toEqual({ kind: "confirmed", orderId });
    expect((await orderOf(orderId)).status).toBe("confirmed");
    expect(edited.at(-1)).toMatchObject({ chatId: -900, messageId: 321 });
    expect(edited.at(-1)!.text).toBe(`Підтверджено № ${number}, у виробництві Київ`);
    expect(answers.at(-1)!.text).toBe("Підтверджено.");
    expect(
      (await t.db.select().from(intakeMessages).where(eq(intakeMessages.id, row.id)))[0]!
        .parseStatus,
    ).toBe("confirmed");
    const historyBefore = (
      await t.db.select().from(orderStatusHistory).where(eq(orderStatusHistory.orderId, orderId))
    ).length;
    const again = await handleCallback(
      t.db,
      callback(callbackData(orderId, "confirm"), 5001, "cb2"),
      deps,
    );
    expect(again).toMatchObject({ kind: "already" });
    expect(answers.at(-1)!.text).toBe(`Уже підтверджено № ${number}`);
    expect(
      (await t.db.select().from(orderStatusHistory).where(eq(orderStatusHistory.orderId, orderId)))
        .length,
    ).toBe(historyBefore);
  });

  it("право: непідключений Telegram, бухгалтер, старший локації й чужа дія отримують «Немає доступу», замовлення лишається чернеткою", async () => {
    const { orderId } = await draft();
    await t.db
      .update(profiles)
      .set({ telegramUserId: 7001 })
      .where(eq(profiles.id, t.users.accountant.id));
    await t.db
      .update(profiles)
      .set({ telegramUserId: 7002 })
      .where(eq(profiles.id, t.users.location_lead.id));
    for (const from of [99999, 7001, 7002]) {
      reset();
      expect(
        await handleCallback(t.db, callback(callbackData(orderId, "confirm"), from), deps),
        String(from),
      ).toEqual({ kind: "denied" });
      expect(answers[0]!.text).toBe("Немає доступу.");
    }
    expect((await orderOf(orderId)).status).toBe("draft");
    expect(edited).toHaveLength(0);
    await t.db
      .update(profiles)
      .set({ telegramUserId: null })
      .where(eq(profiles.id, t.users.accountant.id));
    await t.db
      .update(profiles)
      .set({ telegramUserId: null })
      .where(eq(profiles.id, t.users.location_lead.id));
  });

  it("підтвердити не вдалось (немає типу льоду чи клієнта): текст причини, чернетка лишається, кнопки не зникають", async () => {
    reset();
    const noIce = await draft(parsed({ ice_type: null }));
    // Бот ставить 16 мм сам (D359); тип льоду міг прибрати менеджер.
    await t.db.update(orders).set({ iceTypeId: null }).where(eq(orders.id, noIce.orderId));
    const a = await handleCallback(t.db, callback(callbackData(noIce.orderId, "confirm")), deps);
    expect(a).toMatchObject({ kind: "error" });
    expect(answers.at(-1)!.text).toContain("тип льоду");
    expect((await orderOf(noIce.orderId)).status).toBe("draft");
    const noClient = await draft(
      parsed({ client: { code: null, name_guess: "Хтось", confidence: 0.2 } }),
    );
    await handleCallback(t.db, callback(callbackData(noClient.orderId, "confirm")), deps);
    expect(answers.at(-1)!.text).toContain("Оберіть справжнього клієнта");
    expect((await orderOf(noClient.orderId)).status).toBe("draft");
    expect(edited).toHaveLength(0);
  });

  it("чернетка без способу оплати створюється, але кнопка «Підтвердити» пояснює, що зробити (№4, D258)", async () => {
    reset();
    // Клієнт без типу й без замовлень: звичного способу оплати в нього немає (D293).
    const noPayment = await draft(parsed({ payment_hint: null, client: await newcomer() }));
    expect((await orderOf(noPayment.orderId)).paymentKind).toBe("unknown");
    const outcome = await handleCallback(
      t.db,
      callback(callbackData(noPayment.orderId, "confirm")),
      deps,
    );
    expect(outcome).toMatchObject({ kind: "error" });
    expect(answers.at(-1)!.text).toContain("Вкажіть спосіб оплати");
    expect((await orderOf(noPayment.orderId)).status).toBe("draft");
  });

  it("«Відхилити»: чернетка видалена, заявка «відхилено», повторно відповідає, що вже відхилено", async () => {
    reset();
    const { row, orderId, number } = await draft();
    expect(await handleCallback(t.db, callback(callbackData(orderId, "reject")), deps)).toEqual({
      kind: "rejected",
      orderId,
    });
    expect((await orderOf(orderId)).deletedAt).not.toBeNull();
    expect(
      (await t.db.select().from(intakeMessages).where(eq(intakeMessages.id, row.id)))[0]!
        .parseStatus,
    ).toBe("rejected");
    expect(edited.at(-1)!.text).toBe(`Відхилено: чернетка № ${number}.`);
    const again = await handleCallback(
      t.db,
      callback(callbackData(orderId, "reject"), 5001, "cb3"),
      deps,
    );
    expect(again).toMatchObject({ kind: "already" });
    expect(answers.at(-1)!.text).toBe("Заявку вже відхилено.");
    // Відхилити вже підтверджене не можна.
    const confirmed = await draft();
    await handleCallback(t.db, callback(callbackData(confirmed.orderId, "confirm")), deps);
    expect(
      (await handleCallback(t.db, callback(callbackData(confirmed.orderId, "reject")), deps)).kind,
    ).toBe("already");
    expect((await orderOf(confirmed.orderId)).deletedAt).toBeNull();
  });

  it("«Виправити»: посилання на форму в CRM, статус не міняється", async () => {
    reset();
    const { orderId } = await draft();
    reset();
    expect(await handleCallback(t.db, callback(callbackData(orderId, "edit")), deps)).toEqual({
      kind: "edit_link",
      orderId,
    });
    expect(sent[0]!.text).toContain(`/orders/${orderId}/edit`);
    expect(sent[0]).toMatchObject({ chatId: -900, threadId: 7 });
    expect((await orderOf(orderId)).status).toBe("draft");
  });

  it("невідомі кнопки й чужі дані ігноруються; подія кнопки доходить через handleUpdate", async () => {
    reset();
    expect(await handleCallback(t.db, callback("щось"), deps)).toEqual({ kind: "ignored" });
    expect(answers[0]!.text).toBe("Невідома дія.");
    const { orderId } = await draft();
    const out = await handleUpdate(
      t.db,
      { update_id: 1, callback_query: callback(callbackData(orderId, "confirm")) },
      deps,
    );
    expect(out).toEqual({ kind: "callback", result: "confirmed" });
  });

  it("змінене повідомлення: чернетку оновлено, у відповіді позначка про оновлення", async () => {
    const { row, orderId } = await draft();
    reset();
    await t.db
      .update(intakeMessages)
      .set({ parseStatus: "new", text: "Кафе завтра 55 кг" })
      .where(eq(intakeMessages.id, row.id));
    const outcome = await processAndReply(t.db, row.id, {
      ...deps,
      claude: claude(parsed({ kg_sold: 55 })),
    });
    expect(outcome).toMatchObject({ status: "drafted", updated: true, orderId });
    expect(sent[0]!.text.startsWith("Чернетку оновлено за зміненим повідомленням.")).toBe(true);
    expect(sent[0]!.text).toContain("55 кг");
  });

  const edit = async (messageId: string, result: ParseResult) => {
    await t.db
      .update(intakeMessages)
      .set({ parseStatus: "new", text: "Кафе завтра 55 кг" })
      .where(eq(intakeMessages.id, messageId));
    return processAndReply(t.db, messageId, { ...deps, claude: claude(result) });
  };

  it("змінене повідомлення без способу оплати не стирає той, що вказав менеджер", async () => {
    const client = await newcomer();
    const { row, orderId } = await draft(parsed({ payment_hint: null, client }));
    expect((await orderOf(orderId)).paymentKind).toBe("unknown");
    await updateOrder(t.db, t.users.manager, orderId, { paymentKind: "cash" });
    reset();
    const outcome = await edit(row.id, parsed({ payment_hint: null, client, kg_sold: 55 }));
    expect(outcome).toMatchObject({ status: "drafted", updated: true, orderId });
    expect(await orderOf(orderId)).toMatchObject({ kgSold: "55.000", paymentKind: "cash" });
  });

  it("спосіб оплати зник з виправленого повідомлення: чернетка оновлена, спосіб лишився", async () => {
    const { row, orderId } = await draft(parsed({ payment_hint: "fop" }));
    reset();
    const outcome = await edit(row.id, parsed({ payment_hint: null, kg_sold: 55 }));
    expect(outcome).toMatchObject({ status: "drafted", updated: true, orderId });
    expect(await orderOf(orderId)).toMatchObject({ kgSold: "55.000", paymentKind: "fop" });
  });

  it("новий спосіб оплати у виправленому повідомленні замінює попередній", async () => {
    const { row, orderId } = await draft(parsed({ payment_hint: "fop" }));
    reset();
    await edit(row.id, parsed({ payment_hint: "cash" }));
    expect((await orderOf(orderId)).paymentKind).toBe("cash");
  });

  it("менеджер вибрав клієнта: пункт «Клієнта не визначено» зникає, решта лишається", async () => {
    const unnamed = { code: null, name_guess: "Невідомий бар", confidence: 0.3 };
    const { orderId } = await draft(parsed({ client: unnamed, unclear: ["перевірте дату"] }));
    const notes = async () =>
      ((await orderOf(orderId)).draftPayload as { unclear: string[] }).unclear.join(" | ");
    expect(await notes()).toContain("Клієнта не визначено");
    await updateOrder(t.db, t.users.manager, orderId, { clientId: t.client.id });
    expect(await notes()).not.toContain("Клієнта не визначено");
    expect(await notes()).toContain("перевірте дату");
  });

  it("менеджер змінив клієнта й оплату: правка повідомлення її не переписує (D293)", async () => {
    const unnamed = { code: null, name_guess: "Невідомий бар", confidence: 0.3 };
    const { row, orderId } = await draft(parsed({ client: unnamed, payment_hint: null }));
    // Клієнт, який зазвичай платить на ФОП, цього разу платить готівкою.
    const card = await makeClient(t.db, { name: "Звичний ФОП" });
    await t.db.update(clients).set({ legalType: "fop" }).where(eq(clients.id, card.id));
    await updateOrder(t.db, t.users.manager, orderId, { clientId: card.id, paymentKind: "cash" });
    reset();
    await edit(row.id, parsed({ client: unnamed, payment_hint: null, kg_sold: 55 }));
    expect(await orderOf(orderId)).toMatchObject({ kgSold: "55.000", paymentKind: "cash" });
  });

  const unknownClient = { code: null, name_guess: "Невідомий бар", confidence: 0.3 };

  it("змінене повідомлення без упізнаного клієнта не повертає «Новий клієнт»", async () => {
    const { row, orderId } = await draft(parsed({ client: unknownClient }));
    await updateOrder(t.db, t.users.manager, orderId, { clientId: t.client.id });
    reset();
    await edit(row.id, parsed({ client: unknownClient, kg_sold: 55 }));
    const order = await orderOf(orderId);
    expect(order).toMatchObject({ clientId: t.client.id, kgSold: "55.000" });
    expect(order.draftPayload).toMatchObject({ isPlaceholder: false });
    expect(sent[0]!.text).toContain(
      "Клієнта в повідомленні не визначено: «Невідомий бар». Лишили клієнта з чернетки",
    );
    expect(sent[0]!.buttons![0]!.map((b) => b.text)).toContain("Підтвердити");
  });

  it("клієнта ще не вибрали: після правки чернетка лишається з «Новий клієнт»", async () => {
    const { row, orderId } = await draft(parsed({ client: unknownClient }));
    const placeholder = (await orderOf(orderId)).clientId;
    reset();
    await edit(row.id, parsed({ client: unknownClient, kg_sold: 55 }));
    expect(await orderOf(orderId)).toMatchObject({ clientId: placeholder, kgSold: "55.000" });
    expect(sent[0]!.text).toContain("Клієнта не визначено: «Невідомий бар»");
  });

  it("клієнт, названий у виправленому повідомленні, замінює «Новий клієнт»", async () => {
    const { row, orderId } = await draft(parsed({ client: unknownClient }));
    reset();
    await edit(row.id, parsed());
    expect((await orderOf(orderId)).clientId).toBe(t.client.id);
  });

  /** Другий клієнт зі своєю адресою: на нього менеджер змінює клієнта чернетки. */
  const secondClient = async () => {
    const client = await makeClient(t.db, { name: "Другий клієнт" });
    const [address] = await t.db
      .insert(clientAddresses)
      .values({ clientId: client.id, kind: "delivery", cityText: "Київ", addressText: "вул. А, 1" })
      .returning();
    return { client, addressId: address!.id };
  };

  it("клієнт, якого змінив менеджер, лишається, доки в повідомленні клієнт той самий", async () => {
    const { row, orderId } = await draft();
    const other = await secondClient();
    await updateOrder(t.db, t.users.manager, orderId, {
      clientId: other.client.id,
      addressId: other.addressId,
    });
    const expected = { clientId: other.client.id, addressId: other.addressId };
    reset();
    const outcome = await edit(row.id, parsed({ kg_sold: 55 }));
    expect(outcome).toMatchObject({ status: "drafted", updated: true });
    expect(await orderOf(orderId)).toMatchObject({ ...expected, kgSold: "55.000" });
    expect(sent[0]!.text).toContain("У повідомленні інший клієнт, ніж у чернетці");
    // Розбір без клієнта не робить того самого клієнта в наступній правці «новим».
    await edit(row.id, parsed({ client: unknownClient, kg_sold: 56 }));
    await edit(row.id, parsed({ kg_sold: 57 }));
    expect(await orderOf(orderId)).toMatchObject({ ...expected, kgSold: "57.000" });
  });

  it("інший клієнт у виправленому повідомленні замінює клієнта чернетки й чужу адресу", async () => {
    const { row, orderId } = await draft();
    const other = await secondClient();
    await updateOrder(t.db, t.users.manager, orderId, {
      clientId: other.client.id,
      addressId: other.addressId,
    });
    const third = await makeClient(t.db, { name: "Третій клієнт" });
    const client = { code: third.code, name_guess: null, confidence: 0.9 };
    const outcome = await edit(row.id, parsed({ client, kg_sold: 55 }));
    expect(outcome).toMatchObject({ status: "drafted", updated: true });
    expect(await orderOf(orderId)).toMatchObject({
      clientId: third.id,
      addressId: null,
      kgSold: "55.000",
    });
  });

  it("чернетка без запису про названого клієнта: його впізнають з попереднього розбору", async () => {
    const { row, orderId } = await draft();
    const { namedClientId, ...old } = (await orderOf(orderId)).draftPayload as Record<
      string,
      unknown
    >;
    expect(namedClientId).toBe(t.client.id);
    await t.db.update(orders).set({ draftPayload: old }).where(eq(orders.id, orderId));
    const other = await secondClient();
    await updateOrder(t.db, t.users.manager, orderId, { clientId: other.client.id });
    await edit(row.id, parsed({ kg_sold: 55 }));
    expect((await orderOf(orderId)).clientId).toBe(other.client.id);
  });

  it("ліміт розбору вичерпано: змінене повідомлення не стирає поля чернетки", async () => {
    const { row, orderId } = await draft();
    const before = await orderOf(orderId);
    const tokens = (
      await t.db.select().from(intakeMessages).where(eq(intakeMessages.id, row.id))
    )[0]!.tokensIn;
    await t.db.insert(settings).values({ key: "claude.daily_limit", value: 0 });
    reset();
    try {
      const outcome = await edit(row.id, parsed({ kg_sold: 55 }));
      expect(outcome).toMatchObject({ status: "limit", edited: true, orderId });
      await edit(row.id, parsed({ kg_sold: 56 }));
    } finally {
      await t.db.delete(settings).where(eq(settings.key, "claude.daily_limit"));
    }
    const after = await orderOf(orderId);
    expect(after).toMatchObject({
      kgSold: before.kgSold,
      iceTypeId: before.iceTypeId,
      orderDate: before.orderDate,
      deliveryMethod: before.deliveryMethod,
      paymentKind: before.paymentKind,
      comment: before.comment,
    });
    // Повторна правка під лімітом не дублює позначку.
    const notes = (after.draftPayload as { unclear: string[] }).unclear;
    expect(notes.filter((line) => line === LIMIT_EDIT_NOTE)).toHaveLength(1);
    expect(sent[0]!.text).toContain("зміни з повідомлення не внесено");
    const [saved] = await t.db.select().from(intakeMessages).where(eq(intakeMessages.id, row.id));
    expect(saved).toMatchObject({ parseStatus: "parsed", tokensIn: tokens });
    // Коли ліміт знову є, правка застосовується і позначка зникає.
    await edit(row.id, parsed({ kg_sold: 57 }));
    const applied = await orderOf(orderId);
    expect(applied.kgSold).toBe("57.000");
    expect((applied.draftPayload as { unclear: string[] }).unclear).not.toContain(LIMIT_EDIT_NOTE);
  });

  it("запасний розклад: збій на одному повідомленні рахується й після третього разу стає помилкою (D453)", async () => {
    reset();
    const broken = await message();
    const failing = async () => {
      throw new TypeError("щось зламалось");
    };
    const state = async () =>
      (await t.db.select().from(intakeMessages).where(eq(intakeMessages.id, broken.id)))[0]!
        .parseStatus;
    for (const expected of ["new", "new", "failed"]) {
      const outcome = await retryStuckMessage(t.db, broken.id, { ...deps, claude: failing });
      expect(outcome).toMatchObject({ status: "error", error: expect.any(TypeError) });
      expect(await state()).toBe(expected);
    }
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toContain("Не зміг розібрати, створіть замовлення в CRM");
    // Після одного збою наступна спроба може вдатися.
    const flaky = await message();
    await retryStuckMessage(t.db, flaky.id, { ...deps, claude: failing });
    expect(await retryStuckMessage(t.db, flaky.id, { ...deps, claude: claude(parsed()) })).toEqual({
      status: "drafted",
    });
  });

  it("запасний розклад: без секрету 401", async () => {
    const response = await retryPost(
      new Request("http://x/api/cron/intake-retry", { method: "POST" }),
    );
    expect(response.status).toBe(401);
  });
});
