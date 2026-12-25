import { and, eq } from "drizzle-orm";
import { profiles } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import type { AppUser } from "../guards";
import { answerCallbackQuery, editMessageText, sendMessage } from "../telegram/client";
import type { ProcessDeps } from "./process";

/** Спільне для карток бота в групі: чим писати в Telegram і хто натиснув кнопку. */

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

export const withSender = (db: AnyPgDatabase, deps: FlowDeps): TelegramSender => ({
  ...realSender(db),
  ...(deps.send ? { send: deps.send } : {}),
  ...(deps.edit ? { edit: deps.edit } : {}),
  ...(deps.answer ? { answer: deps.answer } : {}),
});

/** Особисте повідомлення в тестах іде через ту саму підміну `send`; без неї відправляє справжній бот. */
export const directSend = (deps: FlowDeps) =>
  deps.send
    ? (chatId: number, text: string, threadId?: number) => deps.send!({ chatId, text, threadId })
    : undefined;

/** Відповідь Telegram, що не вдалась (бота вилучили з групи, мережа), приймання не ламає. */
export async function safely(task: () => Promise<unknown>): Promise<void> {
  try {
    await task();
  } catch {
    // Не вдалося написати в Telegram: заявка й чернетка вже збережені.
  }
}

export type TgCallback = {
  id: string;
  from: { id: number };
  data?: string;
  message?: { message_id: number; chat: { id: number }; message_thread_id?: number };
};

/** Менеджер чи власник, який натиснув кнопку, за прив'язаним Telegram. */
export async function actorByTelegram(
  db: AnyPgDatabase,
  telegramUserId: number,
): Promise<AppUser | null> {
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
