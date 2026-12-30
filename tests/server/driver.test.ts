import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cashEntries, clientContacts, orders, profiles, telegramSessions } from "@/db/schema";
import { recordCashEntry } from "@/server/cash";
import { driverMarkDelivered, driverRecordCash, listDriverOrders } from "@/server/driver";
import { ValidationError } from "@/server/errors";
import { ForbiddenError } from "@/server/guards";
import { transitionOrder } from "@/server/order-status";
import { clearSession, getSession, setSession } from "@/server/telegram/sessions";
import {
  driverByTelegram,
  cardButtons,
  driverCardText,
  driverDayText,
  handleDriverMessage,
} from "@/server/telegram/driver-flow";
import { BOT_MENU } from "@/server/telegram/menu";
import { handleUpdate } from "@/server/telegram/updates";
import { addDays, todayIso } from "@/utils/isoDate";
import { type OrderTestContext, setupOrderTests } from "./order-helpers";

const TG = 7001;
const CHAT = 7001;

describe("водій: доставки дня, «Доставив», готівка через бота (B12)", () => {
  let t: OrderTestContext;
  type Sent = {
    chatId: number;
    text: string;
    buttons?: { text: string; callbackData?: string; url?: string }[][];
    menu?: string[][];
  };
  const sent: Sent[] = [];
  const edits: (Sent & { messageId: number })[] = [];
  const menus: number[] = [];
  const answers: string[] = [];
  const deps = {
    send: async (p: unknown) => {
      sent.push(p as Sent);
      return { message_id: 100 + sent.length };
    },
    edit: async (p: unknown) => {
      edits.push(p as (typeof edits)[number]);
    },
    setCommands: async (chatId: number) => {
      menus.push(chatId);
    },
    answer: async (p: { text?: string }) => {
      answers.push(p.text ?? "");
    },
  };

  beforeAll(async () => {
    t = await setupOrderTests();
    await t.db
      .update(profiles)
      .set({ telegramUserId: TG })
      .where(eq(profiles.id, t.users.driver.id));
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });
  beforeEach(async () => {
    sent.length = 0;
    answers.length = 0;
    edits.length = 0;
    menus.length = 0;
    await t.db.delete(telegramSessions);
  });

  const delivery = async (
    until: "confirmed" | "packed" = "packed",
    overrides: Parameters<typeof t.create>[0] = {},
  ) => {
    const { id } = await t.create({
      orderDate: todayIso(),
      deliveryMethod: "our_delivery",
      deliveryText: "вул. Хрещатик, 1",
      timeWindow: "10-12",
      paymentKind: "cash",
      ...overrides,
    });
    await transitionOrder(t.db, t.users.owner, id, "confirmed");
    if (until === "packed") {
      await transitionOrder(t.db, t.users.location_lead, id, "packed");
    }
    return id;
  };
  const status = async (id: string) =>
    (await t.db.select().from(orders).where(eq(orders.id, id)))[0]!.status;

  it("перелік: лише власна доставка своєї локації на сьогодні, із сумою готівки", async () => {
    const mine = await delivery();
    await t.create({ orderDate: todayIso(), deliveryMethod: "pickup" });
    await delivery("packed", { orderDate: "2030-01-01" });
    const list = await listDriverOrders(t.db, t.users.driver);
    expect(list.map((o) => o.id)).toContain(mine);
    const order = list.find((o) => o.id === mine)!;
    expect(order).toMatchObject({
      canDeliver: true,
      cashDue: "2250.00",
      place: "вул. Хрещатик, 1",
      timeWindow: "10-12",
    });
    expect(list.every((o) => o.status !== undefined)).toBe(true);
    expect(JSON.stringify(list)).not.toContain("pricePerKg");
    const text = driverCardText(order);
    expect(text.split("\n")[0]).toContain("10-12 · ");
    expect(text).toContain("Взяти готівкою: <b>2");
    // Карта кнопкою під карткою, а не довгим посиланням у тексті (18.12.2026).
    expect(text).not.toContain("google.com");
    const map = { text: "🗺 Карта", url: expect.stringContaining("google.com/maps/search") };
    const done = { text: "✅ Доставив", callbackData: `drv:${mine}:done`, style: "success" };
    expect(cardButtons(order)).toEqual([[map, done]]);
    expect(cardButtons(order, "tomorrow")).toEqual([[map]]);
    // «Ще готують» пояснює, чому немає «Доставив»; на завтра це зайве.
    const waiting = { ...order, canDeliver: false };
    expect(driverCardText(waiting)).toContain("Ще готують");
    expect(driverCardText(waiting, "tomorrow")).not.toContain("Ще готують");
    expect(cardButtons({ ...order, mapQuery: null })).toEqual([[done]]);
    expect(
      cardButtons({ ...order, canDeliver: false, status: "in_production", mapQuery: null }),
    ).toBeUndefined();
  });

  it("телефон: рядок «Подзвонити» з номером разом; без нього контакт клієнта, інакше пояснення (D395)", async () => {
    const id = await delivery("packed", { recipientName: "Олена <1>", recipientPhone: "" });
    const load = async () =>
      (await listDriverOrders(t.db, t.users.driver)).find((o) => o.id === id)!;
    await t.db.delete(clientContacts);
    expect(driverCardText(await load())).toContain("📞 Телефон не вказано");

    await t.db.insert(clientContacts).values([
      { clientId: t.client.id, name: "Другий", phone: "+380670000002" },
      { clientId: t.client.id, name: "Основний", phone: "+380670000001", isPrimary: true },
    ]);
    const fromClient = driverCardText(await load());
    expect(fromClient.split("\n").at(-1)).toBe(
      "📞 <b>Подзвонити:</b> +380670000001 (контакт клієнта)",
    );
    // Чужий текст у розмітці HTML екранується.
    expect(fromClient).toContain("Олена &lt;1&gt;");

    await t.db.update(orders).set({ recipientPhone: "+380500000000" }).where(eq(orders.id, id));
    expect(
      driverCardText(await load())
        .split("\n")
        .at(-1),
    ).toBe("📞 <b>Подзвонити:</b> +380500000000");
    await t.db.delete(clientContacts);
  });

  it("підсумок дня: скільки лишилось і скільки готівки; порожній день; завтра", async () => {
    const id = await delivery();
    const order = (await listDriverOrders(t.db, t.users.driver)).find((o) => o.id === id)!;
    const done = { ...order, status: "closed" as const, isDelivered: true, cashDue: null };
    const plain = (text: string) => text.replace(/\u00a0/g, " ");
    expect(plain(driverDayText("today", "2026-12-24", [order, done]))).toBe(
      "<b>Сьогодні, 24 грудня</b>\nЛишилось 1 з 2 · готівкою взяти 2 250 ₴",
    );
    expect(driverDayText("today", "2026-12-24", [done])).toContain("Усі доставки виконано");
    expect(driverDayText("today", "2026-12-24", [])).toContain("Доставок немає");
    expect(driverDayText("tomorrow", "2026-12-25", [order])).toContain("Доставок: 1");
  });

  it("не водій і водій без локації отримують відмову", async () => {
    await expect(listDriverOrders(t.db, t.users.manager)).rejects.toBeInstanceOf(ForbiddenError);
    const id = await delivery();
    await expect(driverMarkDelivered(t.db, t.users.manager, id)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it("чужа локація: водій не бачить і не чіпає", async () => {
    const id = await delivery();
    const foreign = { ...t.users.driver, locationId: t.otherLocation };
    expect(await listDriverOrders(t.db, foreign)).toEqual([]);
    await expect(driverMarkDelivered(t.db, foreign, id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(driverRecordCash(t.db, foreign, id, "10")).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("«Доставив»: Запаковано → Відправлено; повторно нічого не змінює; не запаковане відхиляє", async () => {
    const early = await delivery("confirmed");
    await expect(driverMarkDelivered(t.db, t.users.driver, early)).rejects.toBeInstanceOf(
      ValidationError,
    );
    const id = await delivery();
    expect(await driverMarkDelivered(t.db, t.users.driver, id)).toMatchObject({
      already: false,
      askCash: true,
      cashDue: "2250.00",
    });
    expect(await status(id)).toBe("shipped");
    expect(await driverMarkDelivered(t.db, t.users.driver, id)).toMatchObject({ already: true });
  });

  it("не готівкова оплата: про готівку не питаємо", async () => {
    const id = await delivery("packed", { paymentKind: "fop" });
    expect(await driverMarkDelivered(t.db, t.users.driver, id)).toMatchObject({ askCash: false });
  });

  it("готівка: «450 грн» записується як бот водія; помилки вводу пояснюються", async () => {
    const id = await delivery();
    await driverMarkDelivered(t.db, t.users.driver, id);
    for (const bad of ["abc", "0", "-5", "", "99999"]) {
      await expect(driverRecordCash(t.db, t.users.driver, id, bad), bad).rejects.toBeInstanceOf(
        ValidationError,
      );
    }
    const result = await driverRecordCash(t.db, t.users.driver, id, "450 грн");
    expect(result).toMatchObject({ remainingSum: "1800.00", settled: false });
    const [entry] = await t.db.select().from(cashEntries).where(eq(cashEntries.orderId, id));
    expect(entry).toMatchObject({
      enteredVia: "driver_bot",
      receivedByText: t.users.driver.fullName,
    });
    const rest = await driverRecordCash(t.db, t.users.driver, id, "1800,00");
    expect(rest.settled).toBe(true);
  });

  it("діалоги: збереження, заміна, очищення, застарілий вважається відсутнім", async () => {
    await setSession(t.db, 1, "a", { x: 1 });
    await setSession(t.db, 1, "b", { y: 2 });
    expect(await getSession(t.db, 1)).toMatchObject({ state: "b", payload: { y: 2 } });
    expect(await getSession(t.db, 1, new Date(Date.now() + 25 * 3_600_000))).toBeNull();
    await clearSession(t.db, 1);
    expect(await getSession(t.db, 1)).toBeNull();
  });

  describe("бот", () => {
    const say = (text: string) =>
      handleUpdate(
        t.db,
        {
          update_id: 1,
          message: {
            message_id: 1,
            chat: { id: CHAT, type: "private" },
            from: { id: TG },
            text,
          },
        },
        deps,
      );
    const press = (data: string) =>
      handleUpdate(
        t.db,
        {
          update_id: 2,
          callback_query: {
            id: "cb",
            from: { id: TG },
            data,
            message: { message_id: 5, chat: { id: CHAT } },
          },
        },
        deps,
      );

    it("/today показує картки, «Доставив» питає готівку, відповідь записується", async () => {
      const id = await delivery();
      await say("/today");
      expect(sent.some((m) => m.text.includes("Хрещатик") && Boolean(m.buttons))).toBe(true);

      sent.length = 0;
      await press(`drv:${id}:done`);
      expect(await status(id)).toBe("shipped");
      expect(sent.at(-1)!.text).toContain("Скільки отримали?");
      // Картка переписана: «Доставлено», кнопок уже немає.
      expect(edits.at(-1)).toMatchObject({ messageId: 5, buttons: undefined });
      expect(edits.at(-1)!.text).toContain("Доставлено");

      await say("abc");
      expect(sent.at(-1)!.text).toContain("числом");
      expect(await getSession(t.db, TG)).not.toBeNull();

      await say("2250");
      expect(sent.at(-1)!.text).toContain("оплачене");
      expect(await getSession(t.db, TG)).toBeNull();
      expect(await status(id)).toBe("closed");
      // Під питанням про готівку кнопок більше немає.
      expect(edits.at(-1)).toMatchObject({ messageId: 101 });
      expect(edits.at(-1)!.text).toContain("Записано");
    });

    it("постійні кнопки «Сьогодні» й «Завтра» (D395): завтра без «Доставив»", async () => {
      const tomorrow = await delivery("packed", {
        orderDate: addDays(todayIso(), 1),
        deliveryText: "вул. Завтрашня, 2",
      });
      await say("🚚 Сьогодні");
      expect(sent[0]!.menu).toEqual(BOT_MENU);
      expect(sent.some((m) => m.text.includes("Завтрашня"))).toBe(false);
      for (const text of ["📅 Завтра", "/tomorrow"]) {
        sent.length = 0;
        await say(text);
        expect(sent[0]).toMatchObject({ menu: BOT_MENU });
        const card = sent.find((m) => m.text.includes("Завтрашня"))!;
        expect(JSON.stringify(card.buttons ?? [])).not.toContain(tomorrow);
      }
    });

    it("готівка однією кнопкою: сума з підпису, повторне натискання не пише вдруге", async () => {
      const id = await delivery();
      await press(`drv:${id}:done`);
      const take = sent.at(-1)!.buttons![0]![0]!;
      expect(take.callbackData).toBe(`drv:${id}:take:2250.00`);
      expect(take.callbackData!.length).toBeLessThanOrEqual(64);
      await press(take.callbackData!);
      expect(edits.at(-1)!.text).toContain("Записано");
      expect(await status(id)).toBe("closed");
      expect(await getSession(t.db, TG)).toBeNull();
      await press(take.callbackData!);
      const entries = await t.db.select().from(cashEntries).where(eq(cashEntries.orderId, id));
      expect(entries).toHaveLength(1);
    });

    it("змінене старе повідомлення із сумою не записує готівку за іншу доставку (D420)", async () => {
      const [first, second] = [await delivery(), await delivery()];
      await press(`drv:${first}:done`);
      await say("200");
      await press(`drv:${second}:done`);
      const edited_message = {
        message_id: 1,
        chat: { id: CHAT, type: "private" },
        from: { id: TG },
        text: "250",
      };
      await handleUpdate(t.db, { update_id: 3, edited_message }, deps);
      const entries = await t.db.select().from(cashEntries);
      expect(entries.filter((entry) => entry.orderId === second)).toHaveLength(0);
      expect(sent.at(-1)!.text).toContain("окремим повідомленням");
      // Діалог про другу доставку триває: нове повідомлення записується.
      await say("300");
      const after = await t.db.select().from(cashEntries);
      expect(after.filter((entry) => entry.orderId === second)).toHaveLength(1);
    });

    it("«Отримав» до «Доставив» готівку не записує", async () => {
      const id = await delivery();
      await press(`drv:${id}:take:2250.00`);
      expect(await t.db.select().from(cashEntries).where(eq(cashEntries.orderId, id))).toEqual([]);
    });

    it("«Інша сума»: часткова лишає борг і кнопку «Внести ще»", async () => {
      const id = await delivery();
      await press(`drv:${id}:done`);
      await press(`drv:${id}:other`);
      expect(sent.at(-1)!.text).toContain("Напишіть суму");
      await say("250");
      expect(sent.at(-1)!.text).toContain("Ще не внесено");
      expect(sent.at(-1)!.buttons![0]![0]!.callbackData).toBe(`drv:${id}:cash`);
      await press(`drv:${id}:cash`);
      expect(sent.at(-1)!.buttons![0]![0]!.callbackData).toBe(`drv:${id}:take:2000.00`);
    });

    it("/start прив'язаному водієві дає кнопки й меню команд", async () => {
      await say("/start");
      expect(sent.at(-1)!.menu).toEqual(BOT_MENU);
      expect(menus).toEqual([CHAT]);
    });

    it("повторне «Доставив» і «Готівку не брали» безпечні; чужий Telegram не має доступу", async () => {
      const id = await delivery();
      await press(`drv:${id}:done`);
      await press(`drv:${id}:done`);
      expect(answers.at(-1)).toContain("Уже відмічено");
      await press(`drv:${id}:nocash`);
      expect(await getSession(t.db, TG)).toBeNull();

      const stranger = await handleUpdate(
        t.db,
        {
          update_id: 3,
          callback_query: { id: "x", from: { id: 999 }, data: `drv:${id}:done` },
        },
        deps,
      );
      expect(stranger).toEqual({ kind: "callback", result: "denied" });
    });

    it("текст без діалогу дає підказку", async () => {
      expect(
        await handleDriverMessage(t.db, t.users.driver, { id: TG }, CHAT, "привіт", deps),
      ).toBe("hint");
    });
  });

  it("виробництво й старший локації возять самі (D241): список, «Доставив», готівка через бота", async () => {
    for (const actor of [t.users.production, t.users.location_lead]) {
      const [profile] = await t.db.select().from(profiles).where(eq(profiles.id, actor.id));
      const id = await delivery();
      const user = { ...actor, locationId: t.location };
      expect(profile!.role).toBe(actor.role);
      expect((await listDriverOrders(t.db, user)).map((order) => order.id)).toContain(id);
      expect(await driverMarkDelivered(t.db, user, id)).toMatchObject({ askCash: true });
      await expect(driverRecordCash(t.db, user, id, "100")).resolves.toBeTruthy();
      await expect(
        driverRecordCash(t.db, { ...user, locationId: t.otherLocation }, id, "10"),
      ).rejects.toBeInstanceOf(ForbiddenError);
    }
  });

  it("власник теж возить (D360): без локації бачить і відмічає доставки всіх локацій", async () => {
    const owner = { ...t.users.owner, locationId: null };
    const here = await delivery();
    const there = await delivery("confirmed", { locationId: t.otherLocation });
    await transitionOrder(t.db, t.otherLead, there, "packed");
    const list = (await listDriverOrders(t.db, owner)).map((order) => order.id);
    expect(list).toEqual(expect.arrayContaining([here, there]));
    expect(await driverMarkDelivered(t.db, owner, there)).toMatchObject({ askCash: true });
    await expect(driverRecordCash(t.db, owner, there, "100")).resolves.toBeTruthy();
  });

  it("власнику бот водія лише на /today і суму готівки; решта як раніше (D360)", async () => {
    const OWNER_TG = 7002;
    await t.db
      .update(profiles)
      .set({ telegramUserId: OWNER_TG })
      .where(eq(profiles.id, t.users.owner.id));
    const ownerSays = (text: string) =>
      handleUpdate(
        t.db,
        {
          update_id: 10,
          message: {
            message_id: 10,
            chat: { id: OWNER_TG, type: "private" },
            from: { id: OWNER_TG },
            text,
          },
        },
        deps,
      );
    const id = await delivery();

    expect(await ownerSays("привіт")).toEqual({ kind: "ignored", reason: "особисте повідомлення" });
    expect(sent.at(-1)!.text).toContain("Заявки приймаю в групі");
    // Прив'язаному власнику `/start` дає кнопки доставок (D395) і всіх замовлень (D401).
    expect(await ownerSays("/start")).toEqual({ kind: "ignored", reason: "водій: /start" });
    expect(sent.at(-1)!.menu).toEqual(BOT_MENU);

    sent.length = 0;
    await ownerSays("/today");
    expect(sent.some((m) => m.text.includes("Хрещатик"))).toBe(true);

    await handleUpdate(
      t.db,
      {
        update_id: 11,
        callback_query: {
          id: "cb",
          from: { id: OWNER_TG },
          data: `drv:${id}:done`,
          message: { message_id: 5, chat: { id: OWNER_TG } },
        },
      },
      deps,
    );
    expect(sent.at(-1)!.text).toContain("Скільки отримали?");
    await ownerSays("2250");
    expect(sent.at(-1)!.text).toContain("оплачене");
    expect(await status(id)).toBe("closed");

    await t.db
      .update(profiles)
      .set({ telegramUserId: null })
      .where(eq(profiles.id, t.users.owner.id));
  });

  it("виробництво не записує готівку з вебу, лише через бота", async () => {
    const id = await delivery();
    await expect(
      recordCashEntry(t.db, t.users.production, { orderId: id, amount: "10" }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("бот впізнає виробництво за Telegram, а менеджера й бухгалтера ні", async () => {
    let telegramId = 880_000;
    for (const [actor, expected] of [
      [t.users.production, true],
      [t.users.location_lead, true],
      [t.users.owner, true],
      [t.users.manager, false],
      [t.users.accountant, false],
    ] as const) {
      telegramId += 1;
      await t.db
        .update(profiles)
        .set({ telegramUserId: telegramId })
        .where(eq(profiles.id, actor.id));
      expect(Boolean(await driverByTelegram(t.db, telegramId)), actor.role).toBe(expected);
    }
  });
});
