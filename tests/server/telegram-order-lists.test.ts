import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { clientContacts, locations, orders, profiles } from "@/db/schema";
import { recordCashEntry } from "@/server/cash";
import type { AppUser } from "@/server/guards";
import { transitionOrder } from "@/server/order-status";
import { ALL_TODAY_BUTTON, ALL_TOMORROW_BUTTON, BOT_MENU } from "@/server/telegram/menu";
import { sendOrderLists } from "@/server/telegram/order-lists";
import { splitText } from "@/server/telegram/split-text";
import { dayOrderText } from "@/server/telegram/tomorrow-list";
import { handleUpdate } from "@/server/telegram/updates";
import { type OrderTestContext, setupOrderTests } from "./order-helpers";

const TODAY = "2034-09-02";
const TOMORROW = "2034-09-03";
const NOW = new Date("2034-09-02T08:00:00Z");

describe("списки всіх замовлень дня за кнопкою в боті (D401)", () => {
  let t: OrderTestContext;
  let kyivId: string;
  let lvivId: string;
  const sent: { chatId: number; text: string; menu?: string[][] }[] = [];
  const commands: number[] = [];
  const deps = {
    now: NOW,
    send: async (params: { chatId: number; text: string; menu?: string[][] }) => {
      sent.push(params);
    },
    setCommands: async (chatId: number) => {
      commands.push(chatId);
    },
  };

  const link = (actor: AppUser, telegramUserId: number, locationId = actor.locationId) =>
    t.db.update(profiles).set({ telegramUserId, locationId }).where(eq(profiles.id, actor.id));
  const say = (from: number, text: string) =>
    handleUpdate(
      t.db,
      {
        update_id: 1,
        message: { message_id: 1, chat: { id: from, type: "private" }, from: { id: from }, text },
      },
      deps,
    );
  const make = async (
    status: "draft" | "confirmed" | "packed" | "shipped" | "paid" | "cancelled",
    overrides: Parameters<OrderTestContext["create"]>[0],
  ) => {
    const { id } = await t.create({ orderDate: TODAY, locationId: kyivId, ...overrides });
    if (status === "draft") return;
    await transitionOrder(t.db, t.users.owner, id, "confirmed");
    // Переходи статусів перевіряють інші тести; тут важить лише те, що показує список.
    if (status === "cancelled")
      await transitionOrder(t.db, t.users.owner, id, "cancelled", { note: "тест" });
    else if (status !== "confirmed")
      await t.db.update(orders).set({ status }).where(eq(orders.id, id));
  };

  beforeAll(async () => {
    t = await setupOrderTests();
    const all = await t.db.select().from(locations);
    kyivId = all.find((row) => row.code === "kyiv")!.id;
    lvivId = all.find((row) => row.code === "lviv")!.id;
    for (const row of all) {
      if (row.id !== kyivId && row.id !== lvivId)
        await t.db.update(locations).set({ isActive: false }).where(eq(locations.id, row.id));
    }
    await link(t.users.manager, 1);
    await link(t.users.location_lead, 2, lvivId);
    await link(t.users.driver, 3, kyivId);
    await link(t.users.owner, 4);

    await make("confirmed", { timeWindow: "09:00", kgSold: 11, deliveryMethod: "our_delivery" });
    await make("packed", { timeWindow: "10:00", kgSold: 12, deliveryMethod: "np" });
    await make("shipped", { timeWindow: "11:00", kgSold: 13, deliveryMethod: "pickup" });
    await make("paid", { timeWindow: "12:00", kgSold: 14, deliveryMethod: "pickup" });
    await make("cancelled", { timeWindow: "13:00", kgSold: 99 });
    await make("draft", { timeWindow: "14:00", kgSold: 98 });
    await make("confirmed", { orderDate: TOMORROW, kgSold: 21, deliveryMethod: "pickup" });
    await make("confirmed", { locationId: lvivId, kgSold: 31, deliveryMethod: "pickup" });
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });
  beforeEach(() => {
    sent.length = 0;
    commands.length = 0;
  });

  it("на сьогодні: статус кожного, підсумок, чернетки числом; міста окремо", async () => {
    await say(1, ALL_TODAY_BUTTON);
    expect(sent).toHaveLength(2);
    const [kyiv, lviv] = sent.map((item) => item.text) as [string, string];
    const blocks = kyiv.replace(/\u00a0/g, " ").split("\n\n");
    expect(blocks[0]).toBe("Замовлення на сьогодні, 02.09.2034, Київ");
    expect(blocks[1]).toContain("1. ⏳ Підтверджено · Кафе Тест · 11 кг · 09:00 · Власна доставка");
    // Безготівкове: ні суми, ні способу оплати (D407).
    expect(blocks[1]).toMatch(/\n📞 не вказано$/);
    expect(blocks[2]).toContain("2. 📦 Запаковано · Кафе Тест · 12 кг · 10:00 · Нова Пошта");
    // Нова Пошта: один рядок, без телефону й грошей.
    expect(blocks[2]).not.toMatch(/\n|📞|💵|₴/);
    expect(blocks[3]).toContain("3. ✅ Видано · Кафе Тест · 13 кг · 11:00 · самовивіз\n");
    expect(blocks[4]).toContain("4. ✅ Видано · Кафе Тест · 14 кг · 12:00 · самовивіз\n");
    expect(kyiv).toContain("Разом: 4 замовл., 50 кг.\nВиконано: 2 з 4.\nЧекають підтвердження: 1.");
    expect(kyiv).not.toMatch(/99 кг|98 кг/);
    expect(lviv).toContain("Львів");
    expect(lviv).toContain("31 кг");
    expect(sent[0]!.menu).toEqual(BOT_MENU);
  });

  it("готівка: скільки взяти, залишок після часткової, не внесена після видачі; ФОП без «взяти»", async () => {
    const day = "2034-09-10";
    const at = new Date("2034-09-10T08:00:00Z");
    const base = { orderDate: day, deliveryMethod: "pickup" as const };
    await make("packed", { ...base, timeWindow: "09:00", kgSold: 10, paymentKind: "cash" });
    await make("packed", { ...base, timeWindow: "10:00", kgSold: 20, paymentKind: "cash" });
    await make("shipped", { ...base, timeWindow: "11:00", kgSold: 30, paymentKind: "cash" });
    await make("packed", { ...base, timeWindow: "12:00", kgSold: 40, paymentKind: "fop" });
    await make("packed", { ...base, timeWindow: "13:00", kgSold: 10, paymentKind: "cash" });
    await make("packed", {
      ...base,
      timeWindow: "14:00",
      kgSold: 10,
      paymentKind: "cash",
      deliveryMethod: "np",
      recipientPhone: "+380670000009",
    });
    const [full] = await t.db
      .select()
      .from(orders)
      .where(and(eq(orders.orderDate, day), eq(orders.timeWindow, "13:00")));
    await recordCashEntry(t.db, t.users.owner, {
      orderId: full!.id,
      amount: "750",
      receivedBy: "Тест",
    });
    const [partly] = await t.db
      .select()
      .from(orders)
      .where(and(eq(orders.orderDate, day), eq(orders.timeWindow, "10:00")));
    await recordCashEntry(t.db, t.users.owner, {
      orderId: partly!.id,
      amount: "500",
      receivedBy: "Тест",
    });
    await sendOrderLists(
      t.db,
      { role: "driver", locationId: kyivId },
      { chatId: 3, day: "today", scope: "all" },
      deps.send,
      at,
    );
    expect(sent).toHaveLength(1);
    const blocks = sent[0]!.text.replace(/\u00a0/g, " ").split("\n\n");
    expect(blocks[1]).toMatch(/💵 готівка: взяти 750([.,]00)? ₴$/);
    expect(blocks[2]).toMatch(/💵 готівка: взяти 1 000([.,]00)? ₴$/);
    expect(blocks[3]).toMatch(/💵 готівка: ще не внесено 2 250([.,]00)? ₴$/);
    expect(blocks[4]).not.toMatch(/💵|₴|ФОП/);
    expect(blocks[5]).toMatch(/💵 готівка: уже внесено$/);
    expect(blocks[6]).toContain("Нова Пошта");
    expect(blocks[6]).not.toMatch(/📞|💵|₴|\+380/);
  });

  it("на завтра: без статусів, кнопкою чи командою", async () => {
    for (const text of [ALL_TOMORROW_BUTTON, "/orders_tomorrow"]) {
      sent.length = 0;
      await say(1, text);
      expect(sent[0]!.text).toContain("Замовлення на завтра, 03.09.2034, Київ");
      expect(sent[0]!.text).toContain("1. Кафе Тест · 21 кг · самовивіз");
      expect(sent[1]!.text).toContain("Львів");
      expect(sent[1]!.text).toContain("Підтверджених замовлень немає.");
    }
  });

  it("старший локації й водій бачать лише свою локацію; чужий Telegram списків не отримує", async () => {
    await say(2, ALL_TODAY_BUTTON);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toContain("Львів");
    expect(sent[0]!.menu).toEqual(BOT_MENU);
    sent.length = 0;
    await say(3, ALL_TODAY_BUTTON);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toContain("Замовлення на сьогодні, 02.09.2034, Київ");
    // Не лише доставки: самовивіз і Нова Пошта теж.
    expect(sent[0]!.text).toContain("Видано");
    expect(sent[0]!.text).toContain("Нова Пошта");
    sent.length = 0;
    await say(999, ALL_TODAY_BUTTON);
    expect(sent.map((item) => item.text).join()).not.toContain("Замовлення на сьогодні");
  });

  it("менеджер отримує кнопки на /start і на будь-який текст", async () => {
    await say(1, "/start");
    expect(sent.at(-1)!.menu).toEqual(BOT_MENU);
    expect(commands).toEqual([1]);
    await say(1, "привіт");
    expect(sent.at(-1)!.text).toContain("Заявки приймаю в групі");
    expect(sent.at(-1)!.menu).toEqual(BOT_MENU);
  });

  it("доставки: менеджеру списком без дій по обох містах, водієві картками як раніше", async () => {
    await say(1, "🚚 Сьогодні");
    expect(sent).toHaveLength(2);
    expect(sent[0]!.text).toContain("Доставки на сьогодні, 02.09.2034, Київ");
    expect(sent[0]!.text).toContain("11 кг");
    expect(sent[0]!.text).not.toMatch(/самовивіз|Нова Пошта/);
    expect(sent[1]!.text).toContain("Доставок немає.");
    sent.length = 0;
    await say(3, "🚚 Сьогодні");
    expect(sent.at(-1)!.text).toContain("Ще готують");
    sent.length = 0;
    await say(999, "🚚 Сьогодні");
    expect(sent.map((item) => item.text).join()).not.toContain("Доставки на сьогодні");
  });

  it("телефон: із замовлення, інакше контакт клієнта", async () => {
    const day = "2034-09-15";
    await make("confirmed", {
      orderDate: day,
      timeWindow: "09:00",
      deliveryMethod: "our_delivery",
      recipientPhone: "+380670000009",
    });
    await make("confirmed", { orderDate: day, timeWindow: "10:00", deliveryMethod: "pickup" });
    await t.db
      .insert(clientContacts)
      .values({ clientId: t.client.id, name: "Основний", phone: "+380670000001", isPrimary: true });
    await sendOrderLists(
      t.db,
      { role: "production", locationId: kyivId },
      { chatId: 5, day: "today", scope: "all" },
      deps.send,
      new Date("2034-09-15T08:00:00Z"),
    );
    await t.db.delete(clientContacts);
    const blocks = sent[0]!.text.split("\n\n");
    expect(blocks[1]).toMatch(/📞 \+380670000009$/);
    expect(blocks[2]).toMatch(/📞 \+380670000001 \(контакт клієнта\)$/);
  });

  it("перенос рядка в імені клієнта не розриває рядок списку", () => {
    const text = dayOrderText({
      id: "x",
      clientId: "c",
      recipientPhone: null,
      total: "0",
      paymentKind: "cash",
      status: "confirmed",
      clientName: "Кирил «Дитяча кімната\n Без Хвиль»",
      kg: 5,
      timeWindow: null,
      deliveryMethod: "pickup",
      deliveryText: null,
    });
    expect(text).toBe("Кирил «Дитяча кімната Без Хвиль» · 5 кг · самовивіз");
  });

  it("довгий список ділиться між замовленнями й нічого не губить", () => {
    const text = Array.from({ length: 60 }, (_, i) => `${i + 1}. ${"а".repeat(100)}\nсума`).join(
      "\n\n",
    );
    const parts = splitText(text);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((part) => part.length <= 4000)).toBe(true);
    expect(parts.join("\n\n")).toBe(text);
  });
});
