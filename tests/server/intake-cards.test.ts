import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cancelAsDuplicateAction,
  deleteDraftOrderAction,
  transitionOrderAction,
} from "@/app/(app)/orders/actions";
import { getDb } from "@/db/client";
import {
  clients,
  intakeDraftCards,
  intakeMessages,
  locations,
  orders,
  profiles,
} from "@/db/schema";
import { requireUser } from "@/server/auth";
import { canConfirmDrafts } from "@/server/intake/confirmers";
import { confirmIntakeDraft, rejectIntakeDraft } from "@/server/intake/drafts";
import type { ParseResult } from "@/server/intake/schema";
import {
  callbackData,
  type CallbackAction,
  describeDraft,
  handleCallback,
  processAndReply,
} from "@/server/intake/telegram-flow";
import { deleteDraftOrder } from "@/server/orders";
import { transitionOrder } from "@/server/order-status";
import type { UserRole } from "@/server/permissions";
import { INITIAL_FORM_STATE, type FormState } from "@/utils/formState";
import { type OrderTestContext, setupOrderTests } from "./order-helpers";

vi.mock("@/server/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/db/client", () => ({ getDb: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
// Обгортки, щоб у тестах гонки змінити замовлення саме між читанням і дією кнопки.
vi.mock("@/server/intake/confirmers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/intake/confirmers")>();
  return { ...actual, canConfirmDrafts: vi.fn(actual.canConfirmDrafts) };
});
vi.mock("@/server/orders", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/orders")>();
  return { ...actual, deleteDraftOrder: vi.fn(actual.deleteDraftOrder) };
});

type Call = {
  method: string;
  body: {
    chat_id?: number;
    message_id?: number;
    text?: string;
    reply_markup?: { inline_keyboard: { text: string }[][] };
  };
};

describe("картки чернеток у групі показують поточний стан (D290)", () => {
  let t: OrderTestContext;
  let kyivId: string;
  let clientCode: string;
  let msgNo = 7000;
  let botMessageNo = 100;
  /** Виклики Bot API: справжній відправник, підмінено лише мережу. */
  const calls: Call[] = [];
  let telegramDown = false;

  const fakeFetch = async (url: string, init: RequestInit) => {
    const method = url.split("/").at(-1)!;
    calls.push({ method, body: JSON.parse(String(init.body)) });
    if (telegramDown) return new Response("{}", { status: 400 });
    const result = method === "sendMessage" ? { message_id: (botMessageNo += 1) } : true;
    return new Response(JSON.stringify({ ok: true, result }), { status: 200 });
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
  const claude = (result: ParseResult) => async () => ({
    result,
    usage: { inputTokens: 100, outputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0 },
    model: "m",
  });

  const draft = async (result = parsed()) => {
    const [row] = await t.db
      .insert(intakeMessages)
      .values({
        telegramChatId: -900,
        telegramMessageId: (msgNo += 1),
        telegramThreadId: 7,
        telegramUserId: 5001,
        locationId: kyivId,
        text: "Кафе завтра 40 кг",
      })
      .returning();
    const outcome = await processAndReply(t.db, row!.id, { claude: claude(result) });
    if (outcome.status !== "drafted") throw new Error(`очікувалась чернетка, є ${outcome.status}`);
    return {
      row: row!,
      orderId: outcome.orderId,
      number: outcome.number,
      extraIds: outcome.extraOrderIds,
    };
  };

  const orderOf = async (id: string) =>
    (await t.db.select().from(orders).where(eq(orders.id, id)))[0]!;
  const cardsOf = async (orderId: string) =>
    (await t.db.select().from(intakeDraftCards).where(eq(intakeDraftCards.orderId, orderId))).map(
      (card) => card.telegramMessageId,
    );
  const edits = () => calls.filter((call) => call.method === "editMessageText");
  /** Оновлення карток іде після відповіді: чекаємо на нього. */
  const waitForEdits = async (count: number) => {
    await vi.waitFor(() => expect(edits()).toHaveLength(count));
    return edits().map((call) => call.body);
  };

  const as = (role: UserRole) => vi.mocked(requireUser).mockResolvedValue(t.users[role]);
  const run = (
    action: (previous: FormState, data: FormData) => Promise<FormState>,
    fields: Record<string, string>,
  ) => {
    const data = new FormData();
    for (const [name, value] of Object.entries(fields)) data.set(name, value);
    return action(INITIAL_FORM_STATE, data);
  };
  /** Дія з redirect кидає службову помилку Next.js. */
  const redirected = async (promise: Promise<unknown>) => {
    await expect(promise).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT"),
    });
  };

  /** Натискання кнопки: відповіді беремо з підміни, а не з мережі. */
  const press = async (orderId: string, action: CallbackAction, messageId = 321) => {
    const sent: string[] = [];
    const edited: { chatId: number; messageId: number; text: string; buttons?: unknown }[] = [];
    const answers: (string | undefined)[] = [];
    const outcome = await handleCallback(
      t.db,
      {
        id: "cb",
        from: { id: 5001 },
        data: callbackData(orderId, action),
        message: { message_id: messageId, chat: { id: -900 }, message_thread_id: 7 },
      },
      {
        send: async (p) => void sent.push(p.text),
        edit: async (p) => void edited.push(p),
        answer: async (p) => void answers.push(p.text),
      },
    );
    return { outcome, sent, edited, answers };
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
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await t.ctx.client.close();
  });
  beforeEach(() => {
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "1:test");
    vi.stubGlobal("fetch", fakeFetch);
    vi.mocked(getDb).mockReturnValue(t.db as unknown as ReturnType<typeof getDb>);
    as("manager");
    calls.length = 0;
    telegramDown = false;
  });

  it("запам'ятовується картка кожної чернетки, і кожного дня з одного повідомлення", async () => {
    const first = await draft(
      parsed({ additional_days: [{ order_date: "2034-07-05", kg_sold: 20 }] }),
    );
    expect(first.extraIds).toHaveLength(1);
    const main = await cardsOf(first.orderId);
    const extra = await cardsOf(first.extraIds[0]!);
    expect(main).toHaveLength(1);
    expect(extra).toHaveLength(1);
    expect(extra[0]).not.toBe(main[0]);
  });

  it("«Підтвердити» у вкладці «Чернетки»: картка без кнопок, картка іншого дня не змінюється", async () => {
    const first = await draft(
      parsed({ additional_days: [{ order_date: "2034-07-05", kg_sold: 20 }] }),
    );
    const [messageId] = await cardsOf(first.extraIds[0]!);
    const extraNumber = (await orderOf(first.extraIds[0]!)).number;
    calls.length = 0;
    await confirmIntakeDraft(t.db, t.users.manager, first.extraIds[0]!);
    const [edit, ...others] = await waitForEdits(1);
    expect(others).toEqual([]);
    expect(edit).toMatchObject({
      chat_id: -900,
      message_id: messageId,
      text: `Підтверджено № ${extraNumber}, у виробництві Київ`,
    });
    expect(edit!.reply_markup).toBeUndefined();
  });

  it("«Відхилити» у вкладці «Чернетки»: картка каже, що чернетку відхилено", async () => {
    const { orderId, number } = await draft();
    calls.length = 0;
    await rejectIntakeDraft(t.db, t.users.manager, orderId);
    const [edit] = await waitForEdits(1);
    expect(edit!.text).toBe(`Відхилено: чернетка № ${number}.`);
    expect(edit!.reply_markup).toBeUndefined();
  });

  it("після правки повідомлення карток дві, і кнопки зникають з обох", async () => {
    const { row, orderId } = await draft();
    await t.db
      .update(intakeMessages)
      .set({ parseStatus: "new", text: "Кафе завтра 55 кг" })
      .where(eq(intakeMessages.id, row.id));
    await processAndReply(t.db, row.id, { claude: claude(parsed({ kg_sold: 55 })) });
    const cards = await cardsOf(orderId);
    expect(cards).toHaveLength(2);
    calls.length = 0;
    await confirmIntakeDraft(t.db, t.users.manager, orderId);
    const done = await waitForEdits(2);
    expect(done.map((edit) => edit.message_id).sort()).toEqual([...cards].sort());
    for (const edit of done) expect(edit.reply_markup).toBeUndefined();
  });

  it("картка замовлення: підтвердження, потім скасування; картка не називає скасоване підтвердженим", async () => {
    const { orderId, number } = await draft();
    calls.length = 0;
    expect(await run(transitionOrderAction, { id: orderId, to: "confirmed" })).toMatchObject({
      status: "success",
    });
    expect((await waitForEdits(1))[0]!.text).toBe(`Підтверджено № ${number}, у виробництві Київ`);
    calls.length = 0;
    await run(transitionOrderAction, { id: orderId, to: "cancelled", note: "Передумали" });
    const [edit] = await waitForEdits(1);
    expect(edit!.text).toBe(`Скасовано № ${number}`);
    expect(edit!.reply_markup).toBeUndefined();
  });

  it("власник повернув замовлення в чернетки: на картці знову кнопки", async () => {
    const { orderId, number } = await draft();
    await confirmIntakeDraft(t.db, t.users.manager, orderId);
    await vi.waitFor(() => expect(edits().length).toBeGreaterThan(0));
    calls.length = 0;
    as("owner");
    await run(transitionOrderAction, { id: orderId, to: "draft", note: "Уточнити кг" });
    const [edit] = await waitForEdits(1);
    expect(edit!.text).toContain(`Чернетка № ${number}:`);
    expect(edit!.reply_markup!.inline_keyboard[0]!.map((button) => button.text)).toEqual([
      "Підтвердити",
      "Виправити",
      "Відхилити",
    ]);
  });

  it("«Видалити чернетку» на картці замовлення: кнопки зникають", async () => {
    const { orderId, number } = await draft();
    calls.length = 0;
    await redirected(run(deleteDraftOrderAction, { id: orderId }));
    const [edit] = await waitForEdits(1);
    expect(edit!.text).toBe(`Відхилено: чернетка № ${number}.`);
    expect(edit!.reply_markup).toBeUndefined();
  });

  it("скасування як дубля: картка «Скасовано»", async () => {
    const original = await t.create();
    const { orderId, number } = await draft();
    calls.length = 0;
    await redirected(run(cancelAsDuplicateAction, { id: orderId, originalId: original.id }));
    const [edit] = await waitForEdits(1);
    expect(edit!.text).toBe(`Скасовано № ${number}`);
  });

  it("Telegram не відповідає: дія в CRM усе одно проходить", async () => {
    const { orderId } = await draft();
    calls.length = 0;
    telegramDown = true;
    await confirmIntakeDraft(t.db, t.users.manager, orderId);
    await waitForEdits(1);
    expect((await orderOf(orderId)).status).toBe("confirmed");
  });

  it("без токена бота CRM нікуди не пише", async () => {
    const { orderId } = await draft();
    calls.length = 0;
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "");
    await confirmIntakeDraft(t.db, t.users.manager, orderId);
    expect(calls).toEqual([]);
  });

  describe("стара кнопка (картка без збереженого id)", () => {
    /** Чернетка, картку якої бот надіслав до D290: CRM її не знає. */
    const oldDraft = async () => {
      const result = await draft();
      await t.db.delete(intakeDraftCards).where(eq(intakeDraftCards.orderId, result.orderId));
      return result;
    };

    it.each(["confirm", "edit", "reject"] as const)(
      "підтверджене, «%s»: справжній стан без кнопок, у групу нічого нового",
      async (action) => {
        const { orderId, number } = await oldDraft();
        await confirmIntakeDraft(t.db, t.users.manager, orderId);
        const result = await press(orderId, action);
        expect(result.outcome).toEqual({ kind: "already", status: "confirmed" });
        expect(result.answers).toEqual([`Уже підтверджено № ${number}`]);
        expect(result.edited).toEqual([
          { chatId: -900, messageId: 321, text: `Підтверджено № ${number}, у виробництві Київ` },
        ]);
        expect(result.sent).toEqual([]);
      },
    );

    it.each(["confirm", "edit", "reject"] as const)(
      "скасоване, «%s»: називаємо скасованим",
      async (action) => {
        const { orderId, number } = await oldDraft();
        await transitionOrder(t.db, t.users.manager, orderId, "cancelled", { note: "Передумали" });
        const result = await press(orderId, action);
        expect(result.outcome).toEqual({ kind: "already", status: "cancelled" });
        expect(result.answers).toEqual([`Замовлення № ${number} скасовано.`]);
        expect(result.edited.map((edit) => edit.text)).toEqual([`Скасовано № ${number}`]);
        expect(result.sent).toEqual([]);
      },
    );

    it.each(["confirm", "edit", "reject"] as const)(
      "видалене, «%s»: кнопки зникають",
      async (action) => {
        const { orderId, number } = await oldDraft();
        await rejectIntakeDraft(t.db, t.users.manager, orderId);
        const result = await press(orderId, action);
        expect(result.outcome).toEqual({ kind: "already", status: "deleted" });
        expect(result.answers).toEqual(["Заявку вже відхилено."]);
        expect(result.edited).toEqual([
          { chatId: -900, messageId: 321, text: `Відхилено: чернетка № ${number}.` },
        ]);
        expect(result.sent).toEqual([]);
      },
    );

    it("замовлення взагалі немає (базу очистили): кнопки теж зникають", async () => {
      const result = await press("123e4567-e89b-42d3-a456-426614174000", "confirm");
      expect(result.answers).toEqual(["Заявку вже відхилено."]);
      expect(result.edited).toEqual([
        { chatId: -900, messageId: 321, text: "Заявку вже відхилено." },
      ]);
    });
  });

  it("натискання прибирає кнопки з усіх карток замовлення", async () => {
    const { orderId } = await draft();
    const [known] = await cardsOf(orderId);
    const result = await press(orderId, "confirm", 999);
    expect(result.edited.map((edit) => edit.messageId).sort()).toEqual([known!, 999].sort());
  });

  it("«Підтвердити», поки замовлення скасовували: відповідь «скасовано», а не «підтверджено»", async () => {
    const { orderId, number } = await draft();
    vi.mocked(canConfirmDrafts).mockImplementationOnce(async () => {
      await transitionOrder(t.db, t.users.manager, orderId, "cancelled", { note: "Передумали" });
      return true;
    });
    const result = await press(orderId, "confirm");
    expect(result.outcome).toEqual({ kind: "already", status: "cancelled" });
    expect(result.answers).toEqual([`Замовлення № ${number} скасовано.`]);
    expect(result.edited.at(-1)!.text).toBe(`Скасовано № ${number}`);
  });

  it("«Відхилити», поки замовлення підтверджували: відповідь «уже підтверджено»", async () => {
    const { orderId, number } = await draft();
    const actual = await vi.importActual<typeof import("@/server/orders")>("@/server/orders");
    vi.mocked(deleteDraftOrder).mockImplementationOnce(async (db, actor, id) => {
      await transitionOrder(db, actor, id, "confirmed");
      return actual.deleteDraftOrder(db, actor, id);
    });
    const result = await press(orderId, "reject");
    expect(result.outcome).toEqual({ kind: "already", status: "confirmed" });
    expect(result.answers).toEqual([`Уже підтверджено № ${number}`]);
    expect((await orderOf(orderId)).deletedAt).toBeNull();
  });

  describe("«Неясно» на картці", () => {
    const unclearOf = async (orderId: string) =>
      ((await orderOf(orderId)).draftPayload as { unclear: string[] }).unclear;

    it.each([
      "тип льоду не вказано",
      "Тип льоду не вказаний.",
      "Не вказано вид льоду",
      "тип льоду в повідомленні не названо",
    ])("пункт моделі «%s» не дублює наш", async (note) => {
      const { orderId } = await draft(parsed({ ice_type: null, unclear: [note] }));
      expect(await unclearOf(orderId)).toEqual(["Тип льоду не вказано: поставлено 16 мм."]);
    });

    it("так само кілограми, дата й спосіб доставки", async () => {
      const { orderId } = await draft(
        parsed({
          order_date: null,
          kg_sold: null,
          delivery: { ...parsed().delivery, method: null },
          unclear: ["кількість льоду не вказана", "Дату не вказано.", "не вказано спосіб доставки"],
        }),
      );
      expect(await unclearOf(orderId)).toEqual([
        "Дату не вказано: поставлено дату повідомлення.",
        "Не вказано кілограмів.",
        "Спосіб доставки не вказано.",
      ]);
    });

    it("пункт із подробицями лишається, а між пунктами немає «.;»", async () => {
      const detail = "Тип льоду не вказано точно: «крупний чи дрібний».";
      const { orderId } = await draft(parsed({ ice_type: null, unclear: [detail] }));
      expect(await unclearOf(orderId)).toEqual([detail, "Тип льоду не вказано: поставлено 16 мм."]);
      const { text } = (await describeDraft(t.db, orderId))!;
      expect(text).toContain(
        "Неясно: Тип льоду не вказано точно: «крупний чи дрібний»; Тип льоду не вказано: поставлено 16 мм.",
      );
      expect(text).not.toMatch(/\.;|\.\./);
    });
  });
});
