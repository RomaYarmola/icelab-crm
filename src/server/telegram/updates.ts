import { and, eq, gt, isNull, ne } from "drizzle-orm";
import { withActor } from "@/db/actor";
import { intakeMessages, locations, orders, profiles, telegramLinkCodes } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import {
  CORRECTION_HINT,
  type Correction,
  correctionOf,
  findCorrectionTarget,
  hasSiblings,
  isCorrectable,
  isCorrectionText,
  notCorrectableText,
  withCorrection,
} from "../intake/correction";
import { handleCorrectionCallback } from "../intake/correction-callback";
import { appliedTextOf, NOT_DRAFT_NOTE } from "../intake/process";
import {
  handleCallback,
  type FlowDeps,
  notAppliedText,
  type TgCallback,
} from "../intake/telegram-flow";
import { sendMessage, TelegramError } from "./client";
import {
  driverByTelegram,
  greetUser,
  handleDriverCallback,
  handleDriverMessage,
  isDriverMessage,
} from "./driver-flow";
import { BOT_MENU, deliveryDayOf, MENU_HINT, orderListDayOf } from "./menu";
import { sendOrderLists } from "./order-lists";
import {
  getTelegramSettings,
  isCaptureActive,
  setTelegramSettings,
  type TelegramSettings,
} from "./settings";

/**
 * Обробка подій Telegram (B11, ТЗ 8.2): повідомлення групи по топіках Київ і Львів, прив'язка
 * користувачів командою `/start КОД`, «визначення топіка» власником. У цьому кроці повідомлення лише
 * записуємо в `intake_messages` (розбір додається далі). Повторна подія з тим самим номером
 * повідомлення нічого не дублює. Помилки відправки відповіді не ламають приймання.
 */

type TgUser = { id: number; is_bot?: boolean; first_name?: string; username?: string };
type TgChat = { id: number; type: string };
export type TgMessage = {
  message_id: number;
  message_thread_id?: number;
  /** Коли повідомлення надіслали (секунди Unix); для зміненого це час першої відправки. */
  date?: number;
  from?: TgUser;
  chat: TgChat;
  text?: string;
  caption?: string;
  voice?: { file_id: string };
  /** На що відповіли. У топіку без відповіді тут службове повідомлення самого топіка. */
  reply_to_message?: { message_id: number; from?: TgUser; text?: string };
};
export type TgUpdate = {
  update_id: number;
  message?: TgMessage;
  edited_message?: TgMessage;
  callback_query?: TgCallback;
};

export type UpdateOutcome =
  | { kind: "ignored"; reason: string }
  | { kind: "bound"; profileId: string }
  | { kind: "bind_failed"; reason: string }
  | { kind: "captured"; target: "kyiv" | "lviv" }
  | { kind: "stored"; id: string; status: "new" | "skipped"; location: "kyiv" | "lviv" }
  | { kind: "updated"; id: string }
  | { kind: "callback"; result: string };

type Deps = FlowDeps & {
  /** Надіслати відповідь; у тестах підміна. */
  send?: (params: Parameters<typeof sendMessage>[1]) => Promise<unknown>;
  now?: Date;
};

const TOPIC_LABELS = { kyiv: "Київ", lviv: "Львів" } as const;

async function reply(
  db: AnyPgDatabase,
  deps: Deps,
  chatId: number,
  text: string,
  extra: { threadId?: number; menu?: string[][] } = {},
): Promise<void> {
  try {
    const send = deps.send ?? ((params) => sendMessage(db, params));
    await send({ chatId, text, threadId: extra.threadId, menu: extra.menu });
  } catch {
    // Відповідь не вдалась (мережа, бот видалений з групи): приймання від цього не залежить.
  }
}

/** Запис про користувача за його Telegram: лише активні профілі. */
async function profileByTelegram(db: AnyPgDatabase, telegramUserId: number) {
  const [row] = await db
    .select()
    .from(profiles)
    .where(and(eq(profiles.telegramUserId, telegramUserId), eq(profiles.isActive, true)));
  return row ?? null;
}

// ---------------------------------------------------------------------------------------------
// Особисте листування: /start КОД
// ---------------------------------------------------------------------------------------------

const START = /^\/start(?:@\w+)?(?:\s+(\S+))?\s*$/i;

async function handlePrivate(
  db: AnyPgDatabase,
  message: TgMessage,
  isEdited: boolean,
  deps: Deps,
): Promise<UpdateOutcome> {
  const chatId = message.chat.id;
  const from = message.from;
  const text = message.text?.trim() ?? "";
  const match = START.exec(text);
  // Доставки тим, хто возить, показує бот водія картками; решті такий самий список, як і всі замовлення.
  const allDay = orderListDayOf(text);
  const listDay = allDay ?? deliveryDayOf(text);
  if (from && listDay) {
    const viewer = await profileByTelegram(db, from.id);
    if (viewer && (allDay || !(await driverByTelegram(db, from.id)))) {
      try {
        const send = deps.send ?? ((params) => sendMessage(db, params));
        const scope = allDay ? "all" : "deliveries";
        await sendOrderLists(db, viewer, { chatId, day: listDay, scope }, send, deps.now);
      } catch (error) {
        // Збій Telegram уже в журналі викликів; помилку бази ховати не можна.
        if (!(error instanceof TelegramError)) throw error;
      }
      return { kind: "ignored", reason: "список замовлень" };
    }
  }
  if (from && !match && text !== "") {
    const driver = await driverByTelegram(db, from.id);
    if (driver && (await isDriverMessage(db, driver, from.id, text, deps.now))) {
      await handleDriverMessage(db, driver, from, chatId, text, deps, isEdited);
      return { kind: "ignored", reason: "водій" };
    }
  }
  if (!from || !match) {
    if (text.startsWith("/") || text === "")
      return { kind: "ignored", reason: "не команда /start" };
    const viewer = from ? await profileByTelegram(db, from.id) : null;
    if (viewer) {
      await reply(db, deps, chatId, `Заявки приймаю в групі. ${MENU_HINT}`, { menu: BOT_MENU });
      return { kind: "ignored", reason: "особисте повідомлення" };
    }
    await reply(
      db,
      deps,
      chatId,
      "Заявки приймаю в групі. Тут працює лише команда /start з кодом із CRM.",
    );
    return { kind: "ignored", reason: "особисте повідомлення" };
  }
  const code = match[1]?.toUpperCase();
  if (!code && from) {
    // Хто возить і вже прив'язаний (і власник): `/start` без коду дає кнопки доставок (D395).
    const driver = await driverByTelegram(db, from.id);
    if (driver) {
      await handleDriverMessage(db, driver, from, chatId, text, deps);
      return { kind: "ignored", reason: "водій: /start" };
    }
    const viewer = await profileByTelegram(db, from.id);
    if (viewer) {
      await greetUser(db, chatId, MENU_HINT, deps);
      return { kind: "ignored", reason: "кнопки: /start" };
    }
  }
  if (!code) {
    await reply(
      db,
      deps,
      chatId,
      "Щоб підключити Telegram, візьміть код у CRM (екран «Прийом заявок») і надішліть мені: /start КОД.",
    );
    return { kind: "ignored", reason: "/start без коду" };
  }

  const now = deps.now ?? new Date();
  const [row] = await db
    .select({ code: telegramLinkCodes, profile: profiles })
    .from(telegramLinkCodes)
    .innerJoin(profiles, eq(profiles.id, telegramLinkCodes.profileId))
    .where(
      and(
        eq(telegramLinkCodes.code, code),
        isNull(telegramLinkCodes.usedAt),
        gt(telegramLinkCodes.expiresAt, now),
      ),
    );
  if (!row || !row.profile.isActive) {
    await reply(db, deps, chatId, "Код не підходить або застарів. Створіть новий у CRM.");
    return { kind: "bind_failed", reason: "код не підходить" };
  }
  const taken = await profileByTelegram(db, from.id);
  if (taken && taken.id !== row.profile.id) {
    await reply(db, deps, chatId, "Цей Telegram уже підключений до іншого користувача.");
    return { kind: "bind_failed", reason: "Telegram зайнятий" };
  }

  await withActor(db, row.profile.id, async (tx) => {
    // Вимкнений користувач більше не тримає цей Telegram: інакше людину з новим профілем не
    // підключити (D432).
    await tx
      .update(profiles)
      .set({ telegramUserId: null })
      .where(
        and(
          eq(profiles.telegramUserId, from.id),
          eq(profiles.isActive, false),
          ne(profiles.id, row.profile.id),
        ),
      );
    await tx
      .update(profiles)
      .set({ telegramUserId: from.id })
      .where(eq(profiles.id, row.profile.id));
    await tx
      .update(telegramLinkCodes)
      .set({ usedAt: now })
      .where(eq(telegramLinkCodes.code, row.code.code));
  });
  // Власник отримує підсумки дня в особистий чат: запам'ятовуємо його.
  if (row.profile.role === "owner") {
    await setTelegramSettings(db, row.profile.id, { ownerChatId: chatId });
  }
  await greetUser(
    db,
    chatId,
    `Готово, ${row.profile.fullName}. Telegram підключено. ${MENU_HINT}`,
    deps,
  );
  return { kind: "bound", profileId: row.profile.id };
}

// ---------------------------------------------------------------------------------------------
// Група: визначення топіка й запис заявок
// ---------------------------------------------------------------------------------------------

async function locationIdFor(db: AnyPgDatabase, which: "kyiv" | "lviv"): Promise<string | null> {
  const [row] = await db
    .select({ id: locations.id })
    .from(locations)
    .where(eq(locations.code, which));
  return row?.id ?? null;
}

function topicOf(settings: TelegramSettings, threadId: number | undefined): "kyiv" | "lviv" | null {
  if (threadId === undefined) return null;
  if (settings.topicKyiv === threadId) return "kyiv";
  if (settings.topicLviv === threadId) return "lviv";
  return null;
}

/**
 * Змінене повідомлення заявки (D145). Ще не розібрану чи невдалу розбираємо з новим текстом, так
 * само заявку з чернеткою. Для підтвердженої, ще не запакованої, різниця текстів стає поправкою з
 * кнопкою «Застосувати» (D406). Решту не чіпаємо: записуємо новий текст і відповідаємо в групі, що
 * зміни не застосовано (D272); так само, коли з повідомлення вийшло кілька замовлень.
 */
async function handleEdit(
  db: AnyPgDatabase,
  message: typeof intakeMessages.$inferSelect,
  text: string,
  deps: Deps,
): Promise<UpdateOutcome> {
  const correction = correctionOf(message);
  // Змінили саму поправку («корект 360» на «корект 370»): розбираємо її ще раз.
  if (correction?.kind === "reply") {
    if (text === message.text) return { kind: "ignored", reason: "текст не змінився" };
    const { attempts: _attempts, ...next } = correction;
    void _attempts;
    await db
      .update(intakeMessages)
      .set({
        text,
        parseStatus: "new",
        parseError: null,
        parseResult: withCorrection(message, next),
      })
      .where(eq(intakeMessages.id, message.id));
    return { kind: "updated", id: message.id };
  }
  const waiting = message.parseStatus === "new" || message.parseStatus === "failed";
  const same = text === message.text;
  // Telegram надсилає правку й тоді, коли текст той самий: вдруге за нього не платимо.
  if (!waiting && same) return { kind: "ignored", reason: "текст не змінився" };
  if (!waiting || message.orderId) {
    const [order] = message.orderId
      ? await db
          .select({
            id: orders.id,
            number: orders.number,
            status: orders.status,
            deletedAt: orders.deletedAt,
          })
          .from(orders)
          .where(eq(orders.id, message.orderId))
      : [];
    const isConfirmed = order?.status === "confirmed" || order?.status === "in_production";
    if (order && isConfirmed && !order.deletedAt && !(await hasSiblings(db, message, order.id))) {
      if (same) return { kind: "ignored", reason: "текст не змінився" };
      const next: Correction = {
        kind: "edit",
        orderId: order.id,
        baseText: correction?.baseText ?? appliedTextOf(message) ?? message.text,
        ...(correction?.card ? { card: correction.card } : {}),
      };
      await db
        .update(intakeMessages)
        .set({
          text,
          parseStatus: "new",
          parseError: null,
          parseResult: withCorrection(message, next),
        })
        .where(eq(intakeMessages.id, message.id));
      return { kind: "updated", id: message.id };
    }
    if (!order || order.status !== "draft" || order.deletedAt) {
      await db
        .update(intakeMessages)
        .set({ text, parseError: NOT_DRAFT_NOTE })
        .where(eq(intakeMessages.id, message.id));
      if (order && !same && message.telegramChatId !== null) {
        await reply(db, deps, message.telegramChatId, await notAppliedText(db, message, order), {
          threadId: message.telegramThreadId ?? undefined,
        });
      }
      return { kind: "ignored", reason: NOT_DRAFT_NOTE };
    }
  }
  // Замовлення повернули в чернетки: далі правка знову йде звичайним розбором, а не поправкою.
  const { correction: _closed, ...rest } = (message.parseResult ?? {}) as Record<string, unknown>;
  void _closed;
  // Текст, який уже враховано в чернетці: якщо її підтвердять до кінця розбору, правка стане
  // поправкою від нього (D433). Успішний розбір цей запис прибирає.
  const parseResult = message.orderId
    ? { ...rest, appliedText: correction?.baseText ?? appliedTextOf(message) ?? message.text }
    : rest;
  await db
    .update(intakeMessages)
    .set({
      text,
      parseStatus: "new",
      parseError: null,
      ...(correction || message.orderId ? { parseResult } : {}),
    })
    .where(eq(intakeMessages.id, message.id));
  return { kind: "updated", id: message.id };
}

/** Чому поправку пропущено: за цим записом її можна розібрати, коли допишуть номер (D435). */
const NO_TARGET_REASON = "поправка: замовлення не визначено або його вже не змінити";

/** Якого замовлення стосується поправка, або відповідь у групу, чому її не прийнято. */
async function resolveCorrection(
  db: AnyPgDatabase,
  message: TgMessage,
  text: string,
): Promise<{ correction: Correction } | { answer: string }> {
  const replied = message.reply_to_message;
  const target = await findCorrectionTarget(
    db,
    message.chat.id,
    text,
    replied && replied.message_id !== message.message_thread_id
      ? {
          messageId: replied.message_id,
          text: replied.text ?? "",
          isBot: replied.from?.is_bot === true,
        }
      : null,
  );
  if (target.kind === "none") return { answer: CORRECTION_HINT };
  if (target.kind === "several") {
    return {
      answer: `З цього повідомлення кілька замовлень: ${target.numbers.map((n) => `№ ${n ?? "—"}`).join(", ")}. Відповідайте на моє повідомлення про потрібне або допишіть його номер.`,
    };
  }
  if (!isCorrectable(target.order)) return { answer: await notCorrectableText(db, target.order) };
  return { correction: { kind: "reply", orderId: target.order.id } };
}

/** Поправку без замовлення змінили: можливо, дописали номер, як просила підказка (D435). */
async function retryCorrection(
  db: AnyPgDatabase,
  existing: typeof intakeMessages.$inferSelect,
  message: TgMessage,
  text: string,
  deps: Deps,
): Promise<UpdateOutcome> {
  if (text === existing.text) return { kind: "ignored", reason: "текст не змінився" };
  if (!isCorrectionText(text)) return { kind: "ignored", reason: "повідомлення вже записане" };
  const resolved = await resolveCorrection(db, message, text);
  if ("answer" in resolved) {
    await db.update(intakeMessages).set({ text }).where(eq(intakeMessages.id, existing.id));
    await reply(db, deps, message.chat.id, resolved.answer, {
      threadId: message.message_thread_id,
    });
    return { kind: "ignored", reason: NO_TARGET_REASON };
  }
  await db
    .update(intakeMessages)
    .set({
      text,
      parseStatus: "new",
      skipReason: null,
      parseError: null,
      parseResult: withCorrection(existing, resolved.correction),
    })
    .where(eq(intakeMessages.id, existing.id));
  return { kind: "updated", id: existing.id };
}

async function handleGroup(
  db: AnyPgDatabase,
  message: TgMessage,
  isEdit: boolean,
  deps: Deps,
): Promise<UpdateOutcome> {
  const from = message.from;
  const settings = await getTelegramSettings(db);
  const now = deps.now ?? new Date();

  // «Визначити топік»: наступне повідомлення прив'язаного власника в потрібному топіку.
  if (!isEdit && isCaptureActive(settings.capture, now) && from) {
    const sender = await profileByTelegram(db, from.id);
    if (sender?.role === "owner") {
      const target = settings.capture!.target;
      if (message.message_thread_id === undefined) {
        await reply(
          db,
          deps,
          message.chat.id,
          "Напишіть у потрібному топіку групи, а не в загальній стрічці.",
        );
        return { kind: "ignored", reason: "визначення топіка: немає топіка" };
      }
      await setTelegramSettings(db, sender.id, {
        groupChatId: message.chat.id,
        [target === "kyiv" ? "topicKyiv" : "topicLviv"]: message.message_thread_id,
        capture: null,
      });
      await reply(db, deps, message.chat.id, `Топік «${TOPIC_LABELS[target]}» запам'ятовано.`, {
        threadId: message.message_thread_id,
      });
      return { kind: "captured", target };
    }
  }

  if (settings.groupChatId === null || message.chat.id !== settings.groupChatId) {
    return { kind: "ignored", reason: "чужа група" };
  }
  const topic = topicOf(settings, message.message_thread_id);
  if (!topic) return { kind: "ignored", reason: "поза топіками Київ і Львів" };

  const text = (message.text ?? message.caption ?? "").trim();
  if (!message.voice && text === "") return { kind: "ignored", reason: "немає тексту" };
  if (text.startsWith("/")) return { kind: "ignored", reason: "команда" };

  const [existing] = await db
    .select()
    .from(intakeMessages)
    .where(
      and(
        eq(intakeMessages.telegramChatId, message.chat.id),
        eq(intakeMessages.telegramMessageId, message.message_id),
      ),
    );
  if (existing) {
    if (isEdit && existing.parseStatus === "skipped" && existing.skipReason === NO_TARGET_REASON) {
      return retryCorrection(db, existing, message, text, deps);
    }
    if (!isEdit || text === "" || existing.parseStatus === "skipped") {
      return { kind: "ignored", reason: "повідомлення вже записане" };
    }
    return handleEdit(db, existing, text, deps);
  }

  const sender = from ? await profileByTelegram(db, from.id) : null;
  let skipReason: string | null = null;
  if (!from || from.is_bot) skipReason = "повідомлення від бота";
  else if (!sender) skipReason = "відправник не підключений до CRM";
  else if (sender.role !== "manager" && sender.role !== "owner") {
    skipReason = "заявки приймаємо лише від менеджерів і власника";
  } else if (message.voice && text === "") skipReason = "голосові поки не підтримуємо";

  // «Корект 360» (D406): поправка до замовлення, а не нова заявка.
  let correction: Correction | null = null;
  let answer: string | null = null;
  if (!skipReason && isCorrectionText(text)) {
    const resolved = await resolveCorrection(db, message, text);
    if ("answer" in resolved) {
      answer = resolved.answer;
      skipReason = NO_TARGET_REASON;
    } else correction = resolved.correction;
  }

  const [created] = await db
    .insert(intakeMessages)
    .values({
      channel: message.voice && text === "" ? "voice" : "telegram",
      telegramChatId: message.chat.id,
      telegramMessageId: message.message_id,
      telegramThreadId: message.message_thread_id ?? null,
      telegramUserId: from?.id ?? null,
      locationId: await locationIdFor(db, topic),
      text,
      voiceFileId: message.voice?.file_id ?? null,
      parseStatus: skipReason ? "skipped" : "new",
      skipReason,
      ...(correction ? { parseResult: { correction } } : {}),
      // «Завтра» рахується від часу повідомлення (D451): Telegram може доставити його пізніше.
      ...(message.date
        ? { createdAt: new Date(Math.min(message.date * 1000, now.getTime())) }
        : {}),
    })
    .onConflictDoNothing()
    .returning({ id: intakeMessages.id });
  if (!created) return { kind: "ignored", reason: "повідомлення вже записане" };
  if (answer)
    await reply(db, deps, message.chat.id, answer, { threadId: message.message_thread_id });
  return {
    kind: "stored",
    id: created.id,
    status: skipReason ? "skipped" : "new",
    location: topic,
  };
}

/** Головна точка: одна подія Telegram: повідомлення групи, особисте листування чи натискання кнопки. */
export async function handleUpdate(
  db: AnyPgDatabase,
  update: TgUpdate,
  deps: Deps = {},
): Promise<UpdateOutcome> {
  if (update.callback_query?.data?.startsWith("drv:")) {
    const result = await handleDriverCallback(db, update.callback_query, deps);
    return { kind: "callback", result };
  }
  if (update.callback_query?.data?.startsWith("cor:")) {
    const result = await handleCorrectionCallback(db, update.callback_query, deps);
    return { kind: "callback", result };
  }
  if (update.callback_query) {
    const result = await handleCallback(db, update.callback_query, deps);
    return { kind: "callback", result: result.kind };
  }
  const message = update.message ?? update.edited_message;
  if (!message) return { kind: "ignored", reason: "це не повідомлення" };
  if (message.chat.type === "private") {
    return handlePrivate(db, message, Boolean(update.edited_message), deps);
  }
  if (message.chat.type === "group" || message.chat.type === "supergroup") {
    return handleGroup(db, message, Boolean(update.edited_message), deps);
  }
  return { kind: "ignored", reason: "канал чи інший чат" };
}
