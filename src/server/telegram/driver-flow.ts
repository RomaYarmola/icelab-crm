import { and, eq } from "drizzle-orm";
import { profiles } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { formatKg, formatMoney } from "@/utils/formatNumber";
import { formatLongDate } from "@/utils/formatDate";
import { addDays, todayIso } from "@/utils/isoDate";
import { mapSearchUrl } from "@/utils/mapLinks";
import {
  cleanCashText,
  type DriverOrder,
  driverMarkDelivered,
  driverRecordCash,
  getDriverOrder,
  listDriverOrders,
} from "../driver";
import { ForbiddenError, type AppUser } from "../guards";
import { ValidationError } from "../errors";
import { canDeliverOrders } from "../permissions";
import type { TgCallback } from "../intake/telegram-flow";
import {
  answerCallbackQuery,
  editMessageText,
  escapeHtml,
  sendMessage,
  setChatCommands,
  type TgButton,
} from "./client";
import { clearSession, getSession, setSession } from "./sessions";

/**
 * Бот водія (B12, ТЗ 6.13, 8.2, D179–D184, D395): постійні кнопки «Сьогодні» й «Завтра» (або `/today`
 * і `/tomorrow`) показують доставки дня, «Доставив» ставить «Відправлено» й питає про готівку: повну
 * суму записує одна кнопка, іншу водій пише сам. Водій у веб не входить.
 */

export type DriverDeps = {
  send?: (params: Parameters<typeof sendMessage>[1]) => Promise<unknown>;
  answer?: (params: Parameters<typeof answerCallbackQuery>[1]) => Promise<unknown>;
  edit?: (params: Parameters<typeof editMessageText>[1]) => Promise<unknown>;
  setCommands?: (chatId: number) => Promise<unknown>;
  now?: Date;
};

const CASH_STATE = "driver_cash";

const TODAY_BUTTON = "🚚 Сьогодні";
const TOMORROW_BUTTON = "📅 Завтра";

/** Постійні кнопки під полем вводу: набирати команди не треба (D395). */
export const DRIVER_MENU = [[TODAY_BUTTON, TOMORROW_BUTTON]];

const DRIVER_COMMANDS = [
  { command: "today", description: "Доставки на сьогодні" },
  { command: "tomorrow", description: "Доставки на завтра" },
];

type DriverDay = "today" | "tomorrow";

const commandOf = (text: string) => /^\/(\w+)(?:@\w+)?/.exec(text)?.[1]?.toLowerCase();

/** Який день просить повідомлення: кнопкою, командою чи старим текстом «Мої доставки». */
function dayOf(text: string): DriverDay | null {
  const command = commandOf(text);
  if (command === "today" || text === TODAY_BUTTON || text === "Мої доставки") return "today";
  if (command === "tomorrow" || text === TOMORROW_BUTTON) return "tomorrow";
  return null;
}

async function safely(task: () => Promise<unknown>): Promise<void> {
  try {
    await task();
  } catch {
    // Відповідь у Telegram не вдалась: дані вже збережені.
  }
}

export async function driverByTelegram(
  db: AnyPgDatabase,
  telegramUserId: number,
): Promise<AppUser | null> {
  const [row] = await db
    .select()
    .from(profiles)
    .where(and(eq(profiles.telegramUserId, telegramUserId), eq(profiles.isActive, true)));
  if (!row || !canDeliverOrders(row.role)) return null;
  // Власник возить без локації (D360), решті ролей локація обов'язкова.
  if (!row.locationId && row.role !== "owner") return null;
  return {
    id: row.id,
    email: null,
    fullName: row.fullName,
    role: row.role,
    locationId: row.locationId,
    locationName: null,
  };
}

type DriverAction = "done" | "cash" | "other" | "nocash" | "take";

const cbData = (orderId: string, action: Exclude<DriverAction, "take">) =>
  `drv:${orderId}:${action}`;
/** Сума в кнопці та сама, що на підписі: якщо борг змінився, запис відхилить перевірка залишку. */
const takeData = (orderId: string, due: string) => `drv:${orderId}:take:${due}`;

export function parseDriverCallback(
  data: string | undefined,
): { orderId: string; action: DriverAction; amount: string | null } | null {
  const match =
    /^drv:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):(?:(done|cash|other|nocash)|take:(\d{1,10}(?:\.\d{1,2})?))$/i.exec(
      data ?? "",
    );
  if (!match) return null;
  return {
    orderId: match[1]!,
    action: (match[2] as DriverAction | undefined) ?? "take",
    amount: match[3] ?? null,
  };
}

const bold = (text: string) => `<b>${escapeHtml(text)}</b>`;

/**
 * Картка доставки для водія (HTML): без цін, лише коли, куди, що везти, скільки взяти готівкою і кому
 * дзвонити. Номер разом і з `+380`, щоб Telegram зробив його активним: натискання відкриває набір.
 */
export function driverCardText(order: DriverOrder, day: DriverDay = "today"): string {
  const what = `📦 ${formatKg(order.kg)} · № ${order.number ?? "—"}`;
  if (order.isDelivered) {
    return [
      bold(`✅ Доставлено · ${order.clientName}`),
      `📍 ${escapeHtml(order.place)}`,
      what,
      ...(order.cashDue
        ? [`💵 Готівка ще не внесена: ${bold(formatMoney(Number(order.cashDue)))}`]
        : []),
    ].join("\n");
  }
  const lines = [
    bold([order.timeWindow, order.clientName].filter(Boolean).join(" · ")),
    `📍 ${escapeHtml(order.place)}`,
    what,
    order.cashDue
      ? `💵 Взяти готівкою: ${bold(formatMoney(Number(order.cashDue)))}`
      : "💵 Готівку брати не треба",
  ];
  if (order.comment) lines.push(`💬 ${escapeHtml(order.comment)}`);
  if (order.recipientName) lines.push(`👤 ${escapeHtml(order.recipientName)}`);
  if (!order.canDeliver && day === "today") lines.push("⏳ Ще готують");
  lines.push(
    "",
    order.recipientPhone
      ? `📞 ${bold("Подзвонити:")} ${order.recipientPhone}${order.isClientPhone ? " (контакт клієнта)" : ""}`
      : "📞 Телефон не вказано",
  );
  return lines.join("\n");
}

/** Кнопки картки: «Карта» і дія водія. На завтра «Доставив» немає. */
export function cardButtons(
  order: DriverOrder,
  day: DriverDay = "today",
): TgButton[][] | undefined {
  const row: TgButton[] = [];
  if (order.isDelivered) {
    if (order.cashDue) {
      row.push({ text: "💵 Внести готівку", callbackData: cbData(order.id, "cash") });
    }
  } else {
    if (order.mapQuery) row.push({ text: "🗺 Карта", url: mapSearchUrl(order.mapQuery) });
    if (order.canDeliver && day === "today") {
      row.push({
        text: "✅ Доставив",
        callbackData: cbData(order.id, "done"),
        style: "success",
      });
    }
  }
  return row.length > 0 ? [row] : undefined;
}

const sumKg = (list: DriverOrder[]) => list.reduce((sum, order) => sum + order.kg, 0);

/** Підсумок дня над картками. */
export function driverDayText(day: DriverDay, date: string, list: DriverOrder[]): string {
  const title = bold(`${day === "today" ? "Сьогодні" : "Завтра"}, ${formatLongDate(date)}`);
  if (list.length === 0) {
    return `${title}\n${day === "today" ? "Доставок немає." : "Доставок поки немає."}`;
  }
  if (day === "tomorrow") {
    return `${title}\nДоставок: ${list.length} · ${formatKg(sumKg(list))}\nСписок ще може змінитись.`;
  }
  const left = list.filter((order) => !order.isDelivered).length;
  const cash = list.reduce((sum, order) => sum + Number(order.cashDue ?? 0), 0);
  const lines = [
    title,
    left === 0
      ? `Усі доставки виконано ✅ (${list.length})`
      : `Лишилось ${left} з ${list.length}${cash > 0 ? ` · готівкою взяти ${formatMoney(cash)}` : ""}`,
  ];
  if (left === 0 && cash > 0) lines.push(`Не внесено готівки: ${formatMoney(cash)}`);
  return lines.join("\n");
}

async function showDay(
  db: AnyPgDatabase,
  driver: AppUser,
  chatId: number,
  day: DriverDay,
  send: NonNullable<DriverDeps["send"]>,
  now: Date,
): Promise<void> {
  const date = day === "today" ? todayIso(now) : addDays(todayIso(now), 1);
  const list = await listDriverOrders(db, driver, date);
  await safely(() =>
    send({ chatId, text: driverDayText(day, date, list), html: true, menu: DRIVER_MENU }),
  );
  // Доставлені лише в підсумку; картка лишається тим, де ще треба внести готівку.
  const cards = list.filter((order) => !order.isDelivered || order.cashDue);
  for (const order of cards) {
    await safely(() =>
      send({
        chatId,
        text: driverCardText(order, day),
        html: true,
        buttons: cardButtons(order, day),
      }),
    );
  }
}

/** «Лишилось доставок: 2» після дії водія. */
async function leftText(db: AnyPgDatabase, driver: AppUser, now: Date): Promise<string> {
  const list = await listDriverOrders(db, driver, todayIso(now));
  const left = list.filter((order) => !order.isDelivered).length;
  return left === 0 ? "Усі доставки на сьогодні виконано ✅" : `Лишилось доставок: ${left}.`;
}

const cashTitle = (order: DriverOrder | null) =>
  order ? bold(`${order.clientName}: готівка`) : bold("Готівка");

/** Питання про готівку: повна сума однією кнопкою, інша текстом. Число можна написати й одразу. */
async function askCash(
  db: AnyPgDatabase,
  telegramUserId: number,
  chatId: number,
  order: DriverOrder,
  due: string,
  send: NonNullable<DriverDeps["send"]>,
  now: Date,
): Promise<void> {
  await setSession(db, telegramUserId, CASH_STATE, { orderId: order.id }, now);
  await safely(async () => {
    const message = (await send({
      chatId,
      text: `${cashTitle(order)}\nСкільки отримали?`,
      html: true,
      buttons: [
        [
          {
            text: `💵 Отримав ${formatMoney(Number(due))}`,
            callbackData: takeData(order.id, due),
            style: "success",
          },
        ],
        [
          { text: "Інша сума", callbackData: cbData(order.id, "other") },
          { text: "Не брав", callbackData: cbData(order.id, "nocash") },
        ],
      ],
    })) as { message_id?: number } | undefined;
    if (message?.message_id) {
      await setSession(
        db,
        telegramUserId,
        CASH_STATE,
        { orderId: order.id, questionId: message.message_id },
        now,
      );
    }
  });
}

/** Меню команд і постійні кнопки для того, хто возить: після підключення і на `/start` (D395). */
export async function greetDriver(
  db: AnyPgDatabase,
  chatId: number,
  text: string,
  deps: DriverDeps = {},
): Promise<void> {
  const send = deps.send ?? ((params) => sendMessage(db, params));
  const setCommands =
    deps.setCommands ??
    ((id: number) => setChatCommands(db, { chatId: id, commands: DRIVER_COMMANDS }));
  await safely(() => send({ chatId, text, menu: DRIVER_MENU }));
  await safely(() => setCommands(chatId));
}

/**
 * Чи це повідомлення для бота водія. Для власника роль водія другорядна (D360): лише кнопки й команди
 * доставок і відповідь у діалозі про готівку. Решта йде звичайним шляхом, як до D360.
 */
export async function isDriverMessage(
  db: AnyPgDatabase,
  driver: AppUser,
  telegramUserId: number,
  text: string,
  now: Date = new Date(),
): Promise<boolean> {
  if (driver.role !== "owner") return true;
  if (dayOf(text)) return true;
  const session = await getSession(db, telegramUserId, now);
  return session?.state === CASH_STATE;
}

/** Особисте повідомлення від прив'язаного водія. Повертає, що зробили (для тестів і журналу). */
export async function handleDriverMessage(
  db: AnyPgDatabase,
  driver: AppUser,
  from: { id: number },
  chatId: number,
  text: string,
  deps: DriverDeps = {},
): Promise<DriverDay | "start" | "cash" | "cash_error" | "hint"> {
  const send = deps.send ?? ((params) => sendMessage(db, params));
  const edit = deps.edit ?? ((params) => editMessageText(db, params));
  const now = deps.now ?? new Date();

  const day = dayOf(text);
  if (day) {
    await clearSession(db, from.id);
    await showDay(db, driver, chatId, day, send, now);
    return day;
  }
  if (commandOf(text) === "start") {
    await clearSession(db, from.id);
    await greetDriver(db, chatId, "Оберіть кнопку внизу: доставки на сьогодні чи на завтра.", deps);
    return "start";
  }

  const session = await getSession(db, from.id, now);
  if (session?.state === CASH_STATE && typeof session.payload.orderId === "string") {
    const { orderId, questionId } = session.payload;
    try {
      const result = await driverRecordCash(db, driver, orderId, text);
      await clearSession(db, from.id);
      const amount = formatMoney(Number(cleanCashText(text).replace(",", ".")));
      if (typeof questionId === "number") {
        // Кнопки під питанням уже не потрібні: сума записана.
        const order = await getDriverOrder(db, driver, orderId);
        await safely(() =>
          edit({
            chatId,
            messageId: questionId,
            text: `${cashTitle(order)}\nЗаписано ${amount} ✅`,
            html: true,
          }),
        );
      }
      const left = await leftText(db, driver, now);
      await safely(() =>
        send(
          result.settled
            ? { chatId, text: `Записано ${amount}, замовлення оплачене ✅\n${left}` }
            : {
                chatId,
                text: `Записано ${amount}. Ще не внесено ${formatMoney(Number(result.remainingSum))}.\n${left}`,
                buttons: [[{ text: "💵 Внести ще", callbackData: cbData(orderId, "cash") }]],
              },
        ),
      );
      return "cash";
    } catch (error) {
      if (error instanceof ValidationError || error instanceof ForbiddenError) {
        // Діалог лишається: водій може виправити суму.
        await safely(() =>
          send({
            chatId,
            text: `${error.message}\nНапишіть суму ще раз або натисніть «${TODAY_BUTTON}», щоб вийти.`,
          }),
        );
        return "cash_error";
      }
      throw error;
    }
  }

  await safely(() =>
    send({
      chatId,
      text: "Я показую доставки. Оберіть кнопку внизу.",
      menu: DRIVER_MENU,
    }),
  );
  return "hint";
}

/** Кнопки водія `drv:<id>:…`. Чужа локація, повторні й застарілі натискання нічого не ламають. */
export async function handleDriverCallback(
  db: AnyPgDatabase,
  callback: TgCallback,
  deps: DriverDeps = {},
): Promise<string> {
  const send = deps.send ?? ((params) => sendMessage(db, params));
  const answer = deps.answer ?? ((params) => answerCallbackQuery(db, params));
  const edit = deps.edit ?? ((params) => editMessageText(db, params));
  const now = deps.now ?? new Date();
  const alert = (text: string) => safely(() => answer({ callbackQueryId: callback.id, text }));

  const parsed = parseDriverCallback(callback.data);
  if (!parsed) {
    await alert("Невідома дія.");
    return "ignored";
  }
  const driver = await driverByTelegram(db, callback.from.id);
  if (!driver) {
    await alert("Немає доступу.");
    return "denied";
  }
  const chatId = callback.message?.chat.id ?? callback.from.id;
  /** Переписує повідомлення, під яким натиснули кнопку. */
  const rewrite = async (text: string, buttons?: TgButton[][]) => {
    const messageId = callback.message?.message_id;
    if (messageId === undefined) return;
    await safely(() => edit({ chatId, messageId, text, html: true, buttons }));
  };

  try {
    const { orderId, action } = parsed;
    if (action === "done") {
      const result = await driverMarkDelivered(db, driver, orderId);
      const order = await getDriverOrder(db, driver, orderId);
      await alert(
        result.already
          ? "Уже відмічено як доставлене."
          : `Доставлено ✅ ${await leftText(db, driver, now)}`,
      );
      // Про готівку питаємо окремим повідомленням, тож під карткою кнопок уже немає.
      if (order) {
        await rewrite(
          driverCardText(result.askCash && !result.already ? { ...order, cashDue: null } : order),
          result.already ? cardButtons(order) : undefined,
        );
      }
      if (result.already) return "already";
      if (result.askCash && result.cashDue && order) {
        await askCash(db, callback.from.id, chatId, order, result.cashDue, send, now);
      }
      return "delivered";
    }

    const order = await getDriverOrder(db, driver, orderId);
    if (action === "nocash") {
      await clearSession(db, callback.from.id);
      await alert("Добре, готівки немає.");
      await rewrite(
        `${cashTitle(order)}\nГотівку не брали.`,
        order?.cashDue
          ? [[{ text: "💵 Внести готівку", callbackData: cbData(orderId, "cash") }]]
          : undefined,
      );
      return "nocash";
    }
    if (!order || !order.isDelivered || !order.cashDue) {
      await alert("Готівку по цьому замовленню вже не очікуємо.");
      return "already";
    }
    if (action === "cash") {
      await alert("Вкажіть суму.");
      await askCash(db, callback.from.id, chatId, order, order.cashDue, send, now);
      return "cash";
    }
    if (action === "other") {
      await setSession(
        db,
        callback.from.id,
        CASH_STATE,
        { orderId, questionId: callback.message?.message_id },
        now,
      );
      await alert("Напишіть суму.");
      await safely(() =>
        send({
          chatId,
          text: `${cashTitle(order)}\nНапишіть суму в гривнях, наприклад 450.`,
          html: true,
        }),
      );
      return "other";
    }
    const amount = parsed.amount ?? "";
    await driverRecordCash(db, driver, orderId, amount);
    await clearSession(db, callback.from.id);
    await alert("Записано ✅");
    await rewrite(
      `${cashTitle(order)}\nЗаписано ${formatMoney(Number(amount))} ✅\n${await leftText(db, driver, now)}`,
    );
    return "taken";
  } catch (error) {
    if (error instanceof ValidationError || error instanceof ForbiddenError) {
      await alert(error.message);
      return "error";
    }
    throw error;
  }
}
