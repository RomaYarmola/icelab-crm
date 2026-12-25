import { desc, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { intakeMessages, orders, orderStatusHistory, profiles } from "@/db/schema";
import type { ClaudeRequest } from "@/server/intake/claude";
import { setConfirmer } from "@/server/intake/confirmers";
import { CORRECTION_HINT, isCorrectionText } from "@/server/intake/correction";
import type { ParseResult } from "@/server/intake/schema";
import { callbackData, handleCallback, processAndReply } from "@/server/intake/telegram-flow";
import { transitionOrder } from "@/server/order-status";
import { updateOrder } from "@/server/orders";
import { setTelegramSettings } from "@/server/telegram/settings";
import { handleUpdate, type TgMessage } from "@/server/telegram/updates";
import { makeProfile } from "../db/helpers";
import { type OrderTestContext, setupOrderTests } from "./order-helpers";

const GROUP = -1003333333333;
const TOPIC = 44;
const MANAGER = 6001;
const HELPER = 6002;
const NOW = new Date("2026-11-10T10:00:00Z");

type Button = { text: string; callbackData: string };
type Sent = { text: string; messageId: number; buttons?: Button[][] };

describe("слово поправки", () => {
  it("«корект», «поправка», «виправте» так, звичайна заявка й «коректно» ні", () => {
    for (const text of ["Корект- 360 на загал", "коррект 360", "Поправка: 360", "виправте на 29"])
      expect(isCorrectionText(text), text).toBe(true);
    for (const text of ["ДСВ 28.12 320 кг доставка", "коректно", "ще 40 кг", "дякую"])
      expect(isCorrectionText(text), text).toBe(false);
  });
});

/** Поправка до замовлення з групи (D406): подія Telegram, розбір, картка й кнопка, як у роботі. */
describe("поправка до замовлення через бота (D406)", () => {
  let t: OrderTestContext;
  let clientCode: string;
  let msgNo = 9000;
  const sent: Sent[] = [];
  const edits: Sent[] = [];
  const alerts: string[] = [];
  const requests: ClaudeRequest[] = [];
  const deps = {
    now: NOW,
    send: async (p: { text: string; buttons?: unknown }) => {
      const messageId = (msgNo += 1);
      sent.push({ text: p.text, messageId, buttons: p.buttons as Button[][] | undefined });
      return { message_id: messageId };
    },
    edit: async (p: { messageId: number; text: string; buttons?: unknown }) => {
      edits.push({ ...p, buttons: p.buttons as Button[][] | undefined });
    },
    answer: async (p: { text?: string }) => {
      alerts.push(p.text ?? "");
    },
  };

  const nothing: ParseResult = {
    client: { code: null, name_guess: null, confidence: 0 },
    order_date: null,
    kg_sold: null,
    ice_type: null,
    box: { type_code: null, count: null, ownership: null },
    delivery: {
      method: null,
      city: null,
      np_warehouse_number: null,
      address: null,
      time_window: null,
      recipient_name: null,
      recipient_phone: null,
    },
    payment_hint: null,
    comment: null,
    unclear: [],
  };
  const claude = (result: Partial<ParseResult>) => async (request: ClaudeRequest) => {
    requests.push(request);
    return {
      result: { ...nothing, ...result },
      usage: { inputTokens: 100, outputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0 },
      model: "m",
    };
  };
  const delivery = (overrides: Partial<ParseResult["delivery"]>) => ({
    ...nothing.delivery,
    ...overrides,
  });

  const message = (overrides: Partial<TgMessage>): TgMessage => ({
    message_id: (msgNo += 1),
    chat: { id: GROUP, type: "supergroup" },
    message_thread_id: TOPIC,
    from: { id: MANAGER },
    ...overrides,
  });
  /** Подія й розбір після неї, як у webhook. */
  const say = async (m: TgMessage, result: Partial<ParseResult> = {}, edited = false) => {
    const event = await handleUpdate(
      t.db,
      edited ? { update_id: 1, edited_message: m } : { update_id: 1, message: m },
      deps,
    );
    if ((event.kind === "stored" && event.status === "new") || event.kind === "updated")
      await processAndReply(t.db, event.id, { ...deps, claude: claude(result) });
    return event;
  };
  const press = (data: string, messageId: number, from = MANAGER) =>
    handleUpdate(
      t.db,
      {
        update_id: 1,
        callback_query: {
          id: "cb",
          from: { id: from },
          data,
          message: { message_id: messageId, chat: { id: GROUP }, message_thread_id: TOPIC },
        },
      },
      deps,
    );
  const lastCard = () => sent.at(-1)!;
  const pressLast = (index: 0 | 1, from = MANAGER) => {
    const card = [...sent].reverse().find((m) => m.buttons)!;
    return press(card.buttons![0]![index]!.callbackData, card.messageId, from);
  };
  const orderOf = async (id: string) =>
    (await t.db.select().from(orders).where(eq(orders.id, id)))[0]!;
  const reset = () => {
    for (const list of [sent, edits, alerts, requests]) list.length = 0;
  };

  /** Заявка з групи, з якої вже є підтверджене замовлення. */
  const confirmed = async (result: Partial<ParseResult> = {}) => {
    const m = message({ text: "Тест 13.11 320 кг самовивіз" });
    await say(m, {
      client: { code: clientCode, name_guess: null, confidence: 0.9 },
      order_date: "2026-11-13",
      kg_sold: 320,
      ice_type: "16mm",
      delivery: delivery({ method: "pickup" }),
      payment_hint: "fop",
      ...result,
    });
    const card = lastCard();
    const orderId = card.buttons![0]![0]!.callbackData.split(":")[1]!;
    await handleCallback(
      t.db,
      {
        id: "cb",
        from: { id: MANAGER },
        data: callbackData(orderId, "confirm"),
        message: { message_id: card.messageId, chat: { id: GROUP } },
      },
      deps,
    );
    expect((await orderOf(orderId)).status).toBe("confirmed");
    reset();
    return { m, card, orderId };
  };
  const replyTo = (messageId: number, text: string, bot?: string): TgMessage =>
    message({
      text,
      reply_to_message: {
        message_id: messageId,
        from: { id: bot ? 1 : MANAGER, is_bot: Boolean(bot) },
        text: bot,
      },
    });
  const countOrders = async () => (await t.db.select({ id: orders.id }).from(orders)).length;

  beforeAll(async () => {
    t = await setupOrderTests();
    clientCode = t.client.code;
    await t.db
      .update(profiles)
      .set({ telegramUserId: MANAGER })
      .where(eq(profiles.id, t.users.manager.id));
    const helper = await makeProfile(t.db, { role: "manager", fullName: "Помічник" });
    await t.db.update(profiles).set({ telegramUserId: HELPER }).where(eq(profiles.id, helper.id));
    // Підтверджує заявки лише менеджер, помічник ні (D151).
    await setConfirmer(t.db, t.users.owner, t.users.manager.id, true);
    await setTelegramSettings(t.db, null, { groupChatId: GROUP, topicKyiv: TOPIC });
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });
  beforeEach(reset);

  it("«корект 360» на заявку: картка «було, стане», замовлення міняє лише «Застосувати»", async () => {
    const { m, orderId } = await confirmed();
    const total = await countOrders();
    await say(replyTo(m.message_id, "Корект- 360 на загал"), { kg_sold: 360 });

    expect(sent).toHaveLength(1);
    expect(lastCard().text).toContain("Кілограми: було 320 кг, стане 360 кг");
    expect(lastCard().buttons![0]!.map((b) => b.text)).toEqual(["Застосувати", "Не змінювати"]);
    // Пробний запис нічого не лишив, нової чернетки немає.
    expect(Number((await orderOf(orderId)).kgSold)).toBe(320);
    expect(await countOrders()).toBe(total);
    // Модель бачить нинішнє замовлення.
    expect(requests[0]!.user).toContain("Кілограми: 320 кг");

    expect(await pressLast(0)).toEqual({ kind: "callback", result: "applied" });
    const order = await orderOf(orderId);
    expect(order).toMatchObject({ status: "confirmed" });
    expect(Number(order.kgSold)).toBe(360);
    expect(Number(order.kgToProduce)).toBe(360);
    expect(edits.at(-1)!.text).toContain("Застосовано:");
    expect(edits.at(-1)!.buttons).toBeUndefined();
    const [history] = await t.db
      .select()
      .from(orderStatusHistory)
      .where(eq(orderStatusHistory.orderId, orderId))
      .orderBy(desc(orderStatusHistory.changedAt))
      .limit(1);
    expect(history!.note).toBe("Поправка з Telegram: Корект- 360 на загал");
  });

  it("застосувати може лише той, хто підтверджує; удруге кнопка не діє", async () => {
    const { card, orderId } = await confirmed();
    await say(replyTo(card.messageId, "корект 360", "Підтверджено"), { kg_sold: 360 });
    expect(await pressLast(0, HELPER)).toEqual({ kind: "callback", result: "denied" });
    expect(await pressLast(0, 999)).toEqual({ kind: "callback", result: "denied" });
    expect(Number((await orderOf(orderId)).kgSold)).toBe(320);
    expect(await pressLast(0)).toEqual({ kind: "callback", result: "applied" });
    expect(await pressLast(0)).toEqual({ kind: "callback", result: "stale" });
    expect(await pressLast(1)).toEqual({ kind: "callback", result: "stale" });
    expect(Number((await orderOf(orderId)).kgSold)).toBe(360);
  });

  it("«Не змінювати» лишає замовлення як є", async () => {
    const { m, orderId } = await confirmed();
    await say(replyTo(m.message_id, "корект 360"), { kg_sold: 360 });
    expect(await pressLast(1, HELPER)).toEqual({ kind: "callback", result: "declined" });
    expect(await pressLast(0)).toEqual({ kind: "callback", result: "stale" });
    expect(Number((await orderOf(orderId)).kgSold)).toBe(320);
  });

  it("замовлення змінили в CRM після картки: перше натискання лише показує нові цифри", async () => {
    const { m, orderId } = await confirmed();
    await say(replyTo(m.message_id, "корект 360"), { kg_sold: 360 });
    await updateOrder(t.db, t.users.manager, orderId, { kgSold: 340 });
    expect(await pressLast(0)).toEqual({ kind: "callback", result: "refreshed" });
    expect(Number((await orderOf(orderId)).kgSold)).toBe(340);
    expect(edits.at(-1)!.text).toContain("було 340 кг, стане 360 кг");
    expect(edits.at(-1)!.buttons).toBeDefined();
    expect(await pressLast(0)).toEqual({ kind: "callback", result: "applied" });
    expect(Number((await orderOf(orderId)).kgSold)).toBe(360);
  });

  it("запаковане не міняє: ні нова поправка, ні стара кнопка", async () => {
    const { m, orderId } = await confirmed();
    await say(replyTo(m.message_id, "корект 360"), { kg_sold: 360 });
    await transitionOrder(t.db, t.users.owner, orderId, "packed");
    expect(await pressLast(0)).toEqual({ kind: "callback", result: "error" });
    expect(edits.at(-1)!.text).toContain("«запаковано»");
    reset();
    await say(replyTo(m.message_id, "корект 370"), { kg_sold: 370 });
    expect(sent[0]!.text).toContain("«запаковано»");
    expect(sent[0]!.buttons).toBeUndefined();
    expect(requests).toHaveLength(0);
    expect(Number((await orderOf(orderId)).kgSold)).toBe(320);
  });

  it("без відповіді на заявку просить уточнити, чернетки не створює; номер у тексті працює", async () => {
    const { orderId } = await confirmed();
    const total = await countOrders();
    // У топіку Telegram ставить відповіддю службове повідомлення самого топіка.
    await say(replyTo(TOPIC, "Корект- 360 на загал"), { kg_sold: 360 });
    expect(sent.map((s) => s.text)).toEqual([CORRECTION_HINT]);
    expect(requests).toHaveLength(0);
    expect(await countOrders()).toBe(total);
    const { number } = await orderOf(orderId);
    await t.db.update(orders).set({ number: 900354 }).where(eq(orders.id, orderId));
    expect(number).not.toBeNull();
    await say(message({ text: "корект № 900354: 360" }), { kg_sold: 360 });
    expect(lastCard().text).toContain("Поправка до № 900354");
    expect(lastCard().text).toContain("стане 360 кг");
  });

  it("кілька днів в одній заявці: просить відповісти на потрібну картку", async () => {
    const m = message({ text: "Тест пт 320, сб 100" });
    await say(m, {
      client: { code: clientCode, name_guess: null, confidence: 0.9 },
      order_date: "2026-11-13",
      kg_sold: 320,
      ice_type: "16mm",
      additional_days: [{ order_date: "2026-11-14", kg_sold: 100 }],
    });
    const second = sent.at(-1)!;
    reset();
    await say(replyTo(m.message_id, "корект 360"), { kg_sold: 360 });
    expect(sent[0]!.text).toContain("кілька замовлень");
    reset();
    await say(replyTo(second.messageId, "корект 120"), { kg_sold: 120 });
    expect(lastCard().text).toContain("було 100 кг, стане 120 кг");
  });

  it("виправлене вручну «виготовити» не йде за кілограмами: картка про це каже", async () => {
    const { m, orderId } = await confirmed();
    await updateOrder(t.db, t.users.manager, orderId, { kgToProduce: "330" });
    await say(replyTo(m.message_id, "корект 360"), { kg_sold: 360 });
    expect(lastCard().text).toContain("Виготовити: лишається 330 кг");
  });

  it("дата, час, доставка й коментар; наявний коментар не затирається", async () => {
    const { m, orderId } = await confirmed({ comment: "дзвонити" });
    await say(replyTo(m.message_id, "корект на 14, доставка Хрещатик 5, 9-11, два бокси, по 80"), {
      order_date: "2026-11-14",
      comment: "без сходів",
      delivery: delivery({
        method: "our_delivery",
        address: "Хрещатик 5",
        time_window: "9-11",
      }),
      box: { type_code: null, count: 2, ownership: null },
      price_per_kg: 80,
    });
    expect(lastCard().text).toContain(
      "Доставка: було самовивіз, стане власна доставка, Хрещатик 5",
    );
    expect(lastCard().text).toContain("Через бота не змінюю: бокси, ціну");
    await pressLast(0);
    expect(await orderOf(orderId)).toMatchObject({
      orderDate: "2026-11-14",
      deliveryMethod: "our_delivery",
      deliveryText: "Хрещатик 5",
      timeWindow: "9-11",
      comment: "дзвонити\nбез сходів",
      boxCount: 0,
    });
    expect(Number((await orderOf(orderId)).kgSold)).toBe(320);
  });

  it("недозволену зміну відхиляє одразу словами, нічого не змінює", async () => {
    const { m, orderId } = await confirmed();
    await say(replyTo(m.message_id, "корект 360,5"), { kg_sold: 360.5 });
    expect(lastCard().text).toContain("не застосувати");
    expect(lastCard().buttons).toBeUndefined();
    await say(replyTo(m.message_id, "корект"), {});
    expect(lastCard().text).toContain("змін не бачу");
    expect(Number((await orderOf(orderId)).kgSold)).toBe(320);
  });

  it("змінену після підтвердження заявку показує поправкою, стара картка гасне", async () => {
    const { m, orderId } = await confirmed();
    await say({ ...m, text: "Тест 13.11 360 кг" }, { kg_sold: 360 }, true);
    expect(requests[0]!.user).toContain("Тест 13.11 320 кг самовивіз");
    expect(requests[0]!.user).toContain("Тест 13.11 360 кг");
    const first = lastCard();
    // Ще одна зміна до «Застосувати»: різниця так само від підтвердженого тексту.
    await say({ ...m, text: "Тест 13.11 370 кг" }, { kg_sold: 370 }, true);
    expect(requests[1]!.user).toContain("Тест 13.11 320 кг самовивіз");
    expect(requests[1]!.user).not.toContain("360 кг");
    expect(edits.at(-1)).toMatchObject({ messageId: first.messageId });
    expect(await press(first.buttons![0]![0]!.callbackData, first.messageId)).toEqual({
      kind: "callback",
      result: "stale",
    });
    expect(await pressLast(0)).toEqual({ kind: "callback", result: "applied" });
    expect(Number((await orderOf(orderId)).kgSold)).toBe(370);
    const [row] = await t.db
      .select()
      .from(intakeMessages)
      .where(eq(intakeMessages.telegramMessageId, m.message_id));
    expect(row).toMatchObject({ parseStatus: "confirmed", orderId });
    // Наступна зміна рахується вже від застосованого тексту.
    await say({ ...m, text: "Тест 13.11 380 кг" }, { kg_sold: 380 }, true);
    expect(requests.at(-1)!.user).toContain("Тест 13.11 370 кг");
  });

  it("чернетку теж можна поправити: її картка показує нові дані", async () => {
    const m = message({ text: "Тест 320" });
    await say(m, {
      client: { code: clientCode, name_guess: null, confidence: 0.9 },
      order_date: "2026-11-13",
      kg_sold: 320,
      ice_type: "16mm",
    });
    const draftCard = lastCard();
    await say(replyTo(m.message_id, "корект 360"), { kg_sold: 360 });
    await pressLast(0);
    expect(edits.at(-1)).toMatchObject({ messageId: draftCard.messageId });
    expect(edits.at(-1)!.text).toContain("360 кг");
    expect(edits.at(-1)!.buttons).toBeDefined();
  });
});
