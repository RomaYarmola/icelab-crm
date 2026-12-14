import { describeIce } from "@/utils/iceLines";
import { loadOrderIceLines } from "../order-ice";
import { canConfirmDrafts, NOT_CONFIRMER_MESSAGE } from "./confirmers";
import { and, eq, isNull } from "drizzle-orm";
import { after } from "next/server";
import {
  boxTypes,
  clients,
  iceTypes,
  intakeDraftCards,
  intakeMessages,
  locations,
  orders,
  profiles,
} from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { DELIVERY_METHOD_LABELS } from "@/constants/orders";
import { formatIsoDate } from "@/utils/isoDate";
import { ValidationError } from "../errors";
import type { AppUser } from "../guards";
import { getPublicUrl } from "../box-labels";
import { deleteDraftOrder } from "../orders";
import { transitionOrder } from "../order-status";
import { notifyOrderChange } from "../production-signal";
import {
  answerCallbackQuery,
  editMessageText,
  getTelegramToken,
  sendMessage,
} from "../telegram/client";
import { sendConfirmedNotice, sendNoClientNotice } from "../telegram/notify";
import { processIntakeMessage, type ProcessDeps, type ProcessOutcome } from "./process";
import type { DraftBuild } from "./draft";
import { withoutMethodName } from "@/utils/delivery";

/**
 * Чернетка в Telegram (B11, ТЗ 6.13, 8.2, D142–D144): відповідь бота в тред заявки з кнопками й
 * обробка кнопок. Кнопки працюють лише для менеджерів і власника, чия роль визначається за прив'язаним
 * Telegram; повторне натискання по вже обробленому замовленню нічого не створює й не міняє.
 *
 * Картка чернетки показує поточний стан замовлення (D290): id надісланих карток зберігаються, і після
 * підтвердження, скасування чи видалення в CRM кнопки з них зникають.
 */

/** Як бот пише в Telegram. Підміняється в тестах. */
export type TelegramSender = {
  send: (params: Parameters<typeof sendMessage>[1]) => Promise<unknown>;
  edit: (params: Parameters<typeof editMessageText>[1]) => Promise<unknown>;
  answer: (params: Parameters<typeof answerCallbackQuery>[1]) => Promise<unknown>;
};

export function realSender(db: AnyPgDatabase): TelegramSender {
  return {
    send: (params) => sendMessage(db, params),
    edit: (params) => editMessageText(db, params),
    answer: (params) => answerCallbackQuery(db, params),
  };
}

export type FlowDeps = Partial<TelegramSender> & {
  claude?: ProcessDeps["claude"];
  now?: Date;
};

const withSender = (db: AnyPgDatabase, deps: FlowDeps): TelegramSender => ({
  ...realSender(db),
  ...(deps.send ? { send: deps.send } : {}),
  ...(deps.edit ? { edit: deps.edit } : {}),
  ...(deps.answer ? { answer: deps.answer } : {}),
});

/** Особисте повідомлення в тестах іде через ту саму підміну `send`; без неї відправляє справжній бот. */
const directSend = (deps: FlowDeps) =>
  deps.send
    ? (chatId: number, text: string, threadId?: number) => deps.send!({ chatId, text, threadId })
    : undefined;

/** Відповідь Telegram, що не вдалась (бота вилучили з групи, мережа), приймання не ламає. */
async function safely(task: () => Promise<unknown>): Promise<void> {
  try {
    await task();
  } catch {
    // Не вдалося написати в Telegram: заявка й чернетка вже збережені.
  }
}

// ---------------------------------------------------------------------------------------------
// Дані кнопок
// ---------------------------------------------------------------------------------------------

export type CallbackAction = "confirm" | "edit" | "reject";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `ord:<id замовлення>:confirm|edit|reject`: до 64 байт, як вимагає Telegram. */
export function callbackData(orderId: string, action: CallbackAction): string {
  return `ord:${orderId}:${action}`;
}

export function parseCallbackData(
  data: string | undefined,
): { orderId: string; action: CallbackAction } | null {
  const match = /^ord:([^:]+):(confirm|edit|reject)$/.exec(data ?? "");
  if (!match || !UUID.test(match[1]!)) return null;
  return { orderId: match[1]!, action: match[2] as CallbackAction };
}

// ---------------------------------------------------------------------------------------------
// Текст чернетки
// ---------------------------------------------------------------------------------------------

/** Пункти «Неясно» одним реченням: крапку чи крапку з комою в кінці пункту не подвоюємо. */
function joinNotes(notes: string[]): string {
  const text = notes.map((note) => note.replace(/[\s.;,]+$/, "")).join("; ");
  return /[!?…]$/.test(text) ? text : `${text}.`;
}

/** Короткий опис чернетки для повідомлення в групі: клієнт, кг, лід, доставка, дата й що неясно. */
export async function describeDraft(
  db: AnyPgDatabase,
  orderId: string,
): Promise<{ text: string; isPlaceholder: boolean; number: number | null } | null> {
  const [row] = await db
    .select({
      order: orders,
      clientName: clients.name,
      isPlaceholder: clients.isPlaceholder,
      iceName: iceTypes.name,
      boxName: boxTypes.name,
    })
    .from(orders)
    .innerJoin(clients, eq(clients.id, orders.clientId))
    .leftJoin(iceTypes, eq(iceTypes.id, orders.iceTypeId))
    .leftJoin(boxTypes, eq(boxTypes.id, orders.boxTypeId))
    .where(and(eq(orders.id, orderId), isNull(orders.deletedAt)));
  if (!row) return null;
  const { order } = row;
  const kg = Number(order.kgSold);
  const iceLines = await loadOrderIceLines(db, order);
  // Кілька видів льоду (D269): кожен зі своїми кілограмами.
  const iceParts =
    iceLines.length > 1
      ? [describeIce(iceLines.map((l) => ({ name: l.iceTypeName, kg: Number(l.kgSold) })))]
      : [kg > 0 ? `${kg.toLocaleString("uk-UA")} кг` : null, row.iceName];
  const delivery = DELIVERY_METHOD_LABELS[order.deliveryMethod];
  const details = withoutMethodName(delivery, order.deliveryText);
  const parts = [
    row.clientName,
    ...iceParts,
    details ? `${delivery} (${details})` : `доставка: ${delivery.toLowerCase()}`,
    order.timeWindow ? `вікно ${order.timeWindow}` : null,
    formatIsoDate(order.orderDate),
  ].filter(Boolean);
  const lines = [`Чернетка № ${order.number ?? "—"}: ${parts.join(", ")}.`];
  if (row.boxName && order.boxCount > 0) lines.push(`Тара: ${order.boxCount} × ${row.boxName}.`);
  const unclear = (order.draftPayload as { unclear?: string[] } | null)?.unclear ?? [];
  if (unclear.length > 0) lines.push(`Неясно: ${joinNotes(unclear)}`);
  return { text: lines.join("\n"), isPlaceholder: row.isPlaceholder, number: order.number };
}

/** Кнопки під чернеткою: без «Підтвердити», поки клієнта не визначено. */
export function draftButtons(orderId: string, isPlaceholder: boolean) {
  const row = [
    ...(isPlaceholder
      ? []
      : [{ text: "Підтвердити", callbackData: callbackData(orderId, "confirm") }]),
    { text: "Виправити", callbackData: callbackData(orderId, "edit") },
    { text: "Відхилити", callbackData: callbackData(orderId, "reject") },
  ];
  return [row];
}

// ---------------------------------------------------------------------------------------------
// Картки в групі: запам'ятати й показати поточний стан (D290)
// ---------------------------------------------------------------------------------------------

type Order = typeof orders.$inferSelect;
type CardPlace = { chatId: number; messageId: number };

/** Чернетку вже обробили: підтвердили, скасували чи видалили. */
const isProcessed = (order: Order) => order.deletedAt !== null || order.status !== "draft";

/** Що написати на картці замовлення, яке вже не чернетка. */
async function processedText(db: AnyPgDatabase, order: Order): Promise<string> {
  const number = order.number ?? "";
  if (order.deletedAt) return `Відхилено: чернетка № ${number}.`.replace(" .", ".");
  if (order.status === "cancelled") return `Скасовано № ${number}`.trim();
  const [location] = await db.select().from(locations).where(eq(locations.id, order.locationId));
  return `Підтверджено № ${number}${location ? `, у виробництві ${location.name}` : ""}`.trim();
}

/** Коротка відповідь тому, хто натиснув стару кнопку. */
function processedAlert(order: Order): string {
  if (order.deletedAt) return "Заявку вже відхилено.";
  if (order.status === "cancelled") return `Замовлення № ${order.number ?? ""} скасовано.`;
  return `Уже підтверджено № ${order.number ?? ""}`.trim();
}

/**
 * Переписує картки замовлення під його поточний стан: оброблене без кнопок, а повернуту в чернетки
 * знову з ними. `pressed` це картка, на якій натиснули кнопку: картки, надіслані до D290, не
 * запам'ятовані, і дізнатись про них можна лише з натискання.
 */
export async function refreshDraftCards(
  db: AnyPgDatabase,
  orderId: string,
  deps: FlowDeps & { pressed?: CardPlace } = {},
): Promise<void> {
  const stored = await db
    .select({
      chatId: intakeDraftCards.telegramChatId,
      messageId: intakeDraftCards.telegramMessageId,
    })
    .from(intakeDraftCards)
    .where(eq(intakeDraftCards.orderId, orderId));
  const cards = new Map(
    [...stored, ...(deps.pressed ? [deps.pressed] : [])].map((card) => [
      `${card.chatId}:${card.messageId}`,
      card,
    ]),
  );
  if (cards.size === 0) return;
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId));
  if (!order) return;

  let content: { text: string; buttons?: ReturnType<typeof draftButtons> };
  if (isProcessed(order)) {
    content = { text: await processedText(db, order) };
  } else {
    const draft = await describeDraft(db, orderId);
    if (!draft) return;
    content = { text: draft.text, buttons: draftButtons(orderId, draft.isPlaceholder) };
  }
  const telegram = withSender(db, deps);
  for (const card of cards.values()) {
    await safely(() => telegram.edit({ ...card, ...content }));
  }
}

/**
 * Оновлення карток після дії в CRM: після відповіді користувачу, а поза запитом (скрипти, тести)
 * одразу. Без токена бота писати нікуди.
 */
export function notifyDraftCards(db: AnyPgDatabase, orderId: string): void {
  if (!getTelegramToken()) return;
  const task = () => refreshDraftCards(db, orderId).catch(() => undefined);
  try {
    after(task);
  } catch {
    void task();
  }
}

// ---------------------------------------------------------------------------------------------
// Розбір повідомлення й відповідь у тред
// ---------------------------------------------------------------------------------------------

/**
 * Розбирає повідомлення-заявку й відповідає в тред: чернеткою з кнопками, повідомленням про
 * помилку розбору чи про вичерпаний ліміт. Нічого не робить для вже оброблених повідомлень.
 */
export async function processAndReply(
  db: AnyPgDatabase,
  messageId: string,
  deps: FlowDeps = {},
): Promise<ProcessOutcome> {
  const outcome = await processIntakeMessage(db, messageId, deps);
  if (outcome.status === "skipped" || outcome.status === "noop") return outcome;
  const telegram = withSender(db, deps);
  const [message] = await db.select().from(intakeMessages).where(eq(intakeMessages.id, messageId));
  if (!message?.telegramChatId) return outcome;
  const target = {
    chatId: message.telegramChatId,
    threadId: message.telegramThreadId ?? undefined,
  };
  const base = await getPublicUrl(db);

  if (outcome.status === "failed") {
    // Не вдалась правка заявки, з якої вже є чернетка: нову створювати не треба, буде дубль.
    const draft = message.orderId ? await describeDraft(db, message.orderId) : null;
    await safely(() =>
      telegram.send({
        ...target,
        text: draft
          ? `Не зміг розібрати змінене повідомлення: чернетка № ${draft.number ?? "—"} лишилась без змін, виправте її в CRM: ${base}/orders/${message.orderId}/edit`
          : `Не зміг розібрати, створіть замовлення в CRM: ${base}/orders/new`,
      }),
    );
    return outcome;
  }

  const described = await describeDraft(db, outcome.orderId);
  if (!described) return outcome;
  const updated = outcome.status === "drafted" && outcome.updated;
  const header =
    outcome.status === "limit"
      ? outcome.edited
        ? "Ліміт розбору на сьогодні вичерпано: зміни з повідомлення не внесено, виправте чернетку в CRM.\n"
        : "Ліміт розбору на сьогодні вичерпано, заповніть чернетку в CRM.\n"
      : updated
        ? "Чернетку оновлено за зміненим повідомленням.\n"
        : "";
  /** Надсилає картку з кнопками й запам'ятовує її id, щоб потім прибрати кнопки. */
  const sendCard = (orderId: string, text: string, isPlaceholder: boolean) =>
    safely(async () => {
      const sentMessage = (await telegram.send({
        ...target,
        text,
        buttons: draftButtons(orderId, isPlaceholder),
      })) as { message_id?: number } | undefined;
      if (!sentMessage?.message_id) return;
      await db
        .insert(intakeDraftCards)
        .values({
          orderId,
          telegramChatId: target.chatId,
          telegramMessageId: sentMessage.message_id,
        })
        .onConflictDoNothing();
    });
  await sendCard(outcome.orderId, `${header}${described.text}`, described.isPlaceholder);
  // Інші дні з того ж повідомлення: кожен окремою відповіддю зі своїми кнопками (D159).
  if (outcome.status === "drafted") {
    for (const extraId of outcome.extraOrderIds) {
      const extra = await describeDraft(db, extraId);
      if (!extra) continue;
      await sendCard(extraId, extra.text, extra.isPlaceholder);
    }
  }
  // Чернетка без клієнта: автору заявки окремо, щоб не загубилась у групі.
  if (described.isPlaceholder && message.telegramUserId) {
    await safely(() =>
      sendNoClientNotice(db, outcome.orderId, message.telegramUserId!, {
        send: directSend(deps),
      }),
    );
  }
  return outcome;
}

// ---------------------------------------------------------------------------------------------
// Кнопки
// ---------------------------------------------------------------------------------------------

export type TgCallback = {
  id: string;
  from: { id: number };
  data?: string;
  message?: { message_id: number; chat: { id: number }; message_thread_id?: number };
};

export type CallbackOutcome =
  | { kind: "confirmed"; orderId: string }
  | { kind: "rejected"; orderId: string }
  | { kind: "edit_link"; orderId: string }
  | { kind: "already"; status: string }
  | { kind: "denied" }
  | { kind: "error"; message: string }
  | { kind: "ignored" };

async function actorByTelegram(db: AnyPgDatabase, telegramUserId: number): Promise<AppUser | null> {
  const [row] = await db
    .select()
    .from(profiles)
    .where(and(eq(profiles.telegramUserId, telegramUserId), eq(profiles.isActive, true)));
  if (!row || (row.role !== "owner" && row.role !== "manager")) return null;
  return {
    id: row.id,
    email: null,
    fullName: row.fullName,
    role: row.role,
    locationId: row.locationId,
    locationName: null,
  };
}

/** Натискання кнопки під чернеткою. Усі відповіді користувачу йдуть через `answerCallbackQuery`. */
export async function handleCallback(
  db: AnyPgDatabase,
  callback: TgCallback,
  deps: FlowDeps = {},
): Promise<CallbackOutcome> {
  const telegram = withSender(db, deps);
  const alert = (text: string) =>
    safely(() => telegram.answer({ callbackQueryId: callback.id, text }));

  const parsed = parseCallbackData(callback.data);
  if (!parsed) {
    await alert("Невідома дія.");
    return { kind: "ignored" };
  }
  const actor = await actorByTelegram(db, callback.from.id);
  if (!actor) {
    await alert("Немає доступу.");
    return { kind: "denied" };
  }
  const [order] = await db.select().from(orders).where(eq(orders.id, parsed.orderId));
  const pressed = callback.message
    ? { chatId: callback.message.chat.id, messageId: callback.message.message_id }
    : undefined;
  if (!order) {
    await alert("Заявку вже відхилено.");
    if (pressed) await safely(() => telegram.edit({ ...pressed, text: "Заявку вже відхилено." }));
    return { kind: "already", status: "deleted" };
  }
  const refresh = () => refreshDraftCards(db, order.id, { ...deps, pressed });
  /** Замовлення вже оброблене: кажемо, що з ним, і прибираємо застарілі кнопки. */
  const stale = async (current: Order): Promise<CallbackOutcome> => {
    await alert(processedAlert(current));
    await refresh();
    return { kind: "already", status: current.deletedAt ? "deleted" : current.status };
  };
  /** Дія не вдалась, бо замовлення тим часом обробили (у CRM чи іншою кнопкою). */
  const processedMeanwhile = async (): Promise<Order | null> => {
    const [current] = await db.select().from(orders).where(eq(orders.id, order.id));
    return current && isProcessed(current) ? current : null;
  };
  const settle = (status: "confirmed" | "rejected") =>
    db
      .update(intakeMessages)
      .set({ parseStatus: status })
      .where(eq(intakeMessages.orderId, order.id));

  if (isProcessed(order)) return stale(order);

  if (parsed.action === "edit") {
    const base = await getPublicUrl(db);
    await alert("Відкрийте форму в CRM.");
    if (callback.message) {
      const { chat, message_thread_id: threadId } = callback.message;
      await safely(() =>
        telegram.send({
          chatId: chat.id,
          threadId,
          text: `Виправте чернетку № ${order.number ?? ""} у CRM: ${base}/orders/${order.id}/edit`,
        }),
      );
    }
    return { kind: "edit_link", orderId: order.id };
  }

  if (parsed.action === "reject") {
    try {
      await deleteDraftOrder(db, actor, order.id);
    } catch (error) {
      if (!(error instanceof ValidationError)) throw error;
      const current = await processedMeanwhile();
      if (current) return stale(current);
      await alert(error.message);
      return { kind: "error", message: error.message };
    }
    await settle("rejected");
    await alert("Відхилено.");
    await refresh();
    return { kind: "rejected", orderId: order.id };
  }

  if (!(await canConfirmDrafts(db, actor.id))) {
    await alert(NOT_CONFIRMER_MESSAGE);
    return { kind: "denied" };
  }
  try {
    await transitionOrder(db, actor, order.id, "confirmed");
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    // Хтось міг встигнути раніше: тоді це не помилка введення.
    const current = await processedMeanwhile();
    if (current) return stale(current);
    await alert(error.message);
    return { kind: "error", message: error.message };
  }
  await settle("confirmed");
  notifyOrderChange(db, order.id);
  await safely(() => sendConfirmedNotice(db, order.id, actor.id, { send: directSend(deps) }));
  await alert("Підтверджено.");
  await refresh();
  return { kind: "confirmed", orderId: order.id };
}

export type { DraftBuild };
