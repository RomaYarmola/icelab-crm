import { and, eq } from "drizzle-orm";
import { intakeMessages, orders } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { notifyOrderChange } from "../production-signal";
import { sendChangedTodayNotice } from "../telegram/notify";
import { canConfirmDrafts, NOT_CONFIRMER_MESSAGE } from "./confirmers";
import {
  applyChange,
  type Correction,
  correctionButtons,
  correctionOf,
  correctionText,
  diffLines,
  isCorrectable,
  isRuleError,
  notCorrectableText,
  parseCorrectionData,
  previewChange,
  type Snapshot,
  withCorrection,
} from "./correction";
import { refreshDraftCards } from "./telegram-flow";
import {
  actorByTelegram,
  directSend,
  type FlowDeps,
  safely,
  type TgCallback,
  withSender,
} from "./telegram-sender";

/**
 * Кнопки під карткою поправки (D406). «Застосувати» натискають лише ті, хто підтверджує заявки
 * (D151), «Не змінювати» будь-який менеджер. Замовлення тим часом змінили в CRM: перше натискання
 * лише показує нові цифри, щоб ніхто не застосував того, чого не бачив.
 */

export type CorrectionCallbackOutcome =
  "applied" | "declined" | "stale" | "refreshed" | "denied" | "error" | "ignored";

const same = (a: Snapshot | undefined, b: Snapshot) =>
  a !== undefined && Object.entries(b).every(([key, value]) => a[key as keyof Snapshot] === value);

/** Усередині транзакції: замовлення вже не таке, як на картці. */
class Changed extends Error {}

export async function handleCorrectionCallback(
  db: AnyPgDatabase,
  callback: TgCallback,
  deps: FlowDeps = {},
): Promise<CorrectionCallbackOutcome> {
  const telegram = withSender(db, deps);
  const alert = (text: string) =>
    safely(() => telegram.answer({ callbackQueryId: callback.id, text }));
  const parsed = parseCorrectionData(callback.data);
  if (!parsed) {
    await alert("Невідома дія.");
    return "ignored";
  }
  const actor = await actorByTelegram(db, callback.from.id);
  if (!actor) {
    await alert("Немає доступу.");
    return "denied";
  }
  const pressed = callback.message
    ? { chatId: callback.message.chat.id, messageId: callback.message.message_id }
    : null;
  const rewrite = async (text: string, isOpen = false) => {
    if (!pressed) return;
    const buttons = isOpen ? correctionButtons(parsed.messageId) : undefined;
    await safely(() => telegram.edit({ ...pressed, text, buttons }));
  };

  const [message] = await db
    .select()
    .from(intakeMessages)
    .where(eq(intakeMessages.id, parsed.messageId));
  const correction = message ? correctionOf(message) : null;
  // Чинна лише остання картка: повідомлення могли змінити ще раз.
  const isCurrent =
    message?.parseStatus === "parsed" &&
    correction?.change !== undefined &&
    (!correction.card || !pressed || correction.card.messageId === pressed.messageId);
  if (!message || !correction?.change || !isCurrent) {
    await alert("Ця поправка вже не діє.");
    return "stale";
  }
  const { change, orderId } = correction;
  /** Поправку закрито. Для зміненої заявки її теперішній текст стає врахованим. */
  const closed: Correction = {
    kind: correction.kind,
    orderId,
    ...(correction.kind === "edit" ? { baseText: message.text } : {}),
  };
  /** Закриває поправку один раз: друге натискання вже не знайде її відкритою. */
  const close = async (target: AnyPgDatabase, status: "confirmed" | "rejected") => {
    const rows = await target
      .update(intakeMessages)
      .set({
        // Сама заявка лишається підтвердженою, хоч би чим закінчилась поправка до неї.
        parseStatus: correction.kind === "edit" ? "confirmed" : status,
        parseResult: withCorrection(message, closed),
      })
      .where(and(eq(intakeMessages.id, message.id), eq(intakeMessages.parseStatus, "parsed")))
      .returning({ id: intakeMessages.id });
    return rows.length > 0;
  };
  const text = (lines: string[]) => correctionText(db, orderId, lines, correction.notes);

  if (parsed.action === "skip") {
    if (!(await close(db, "rejected"))) {
      await alert("Ця поправка вже не діє.");
      return "stale";
    }
    await alert("Лишили без змін.");
    await rewrite(await text([`Не змінено: ${actor.fullName}.`]));
    return "declined";
  }

  if (!(await canConfirmDrafts(db, actor.id))) {
    await alert(NOT_CONFIRMER_MESSAGE);
    return "denied";
  }
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId));
  if (!order || !isCorrectable(order)) {
    await close(db, "rejected");
    await alert("Замовлення вже не змінити.");
    await rewrite(order ? await notCorrectableText(db, order) : "Замовлення не знайдено.");
    return "error";
  }

  let result: { before: Snapshot; after: Snapshot };
  try {
    result = await db.transaction(async (tx) => {
      const txDb = tx as unknown as AnyPgDatabase;
      if (!(await close(txDb, "confirmed"))) throw new Changed();
      const note = `Поправка з Telegram: ${message.text}`.slice(0, 500);
      const applied = await applyChange(txDb, actor, orderId, change, { note, now: deps.now });
      if (!same(correction.before, applied.before)) throw new Changed();
      return applied;
    });
  } catch (error) {
    if (!(error instanceof Changed) && !isRuleError(error)) throw error;
    const [current] = await db
      .select({ status: intakeMessages.parseStatus })
      .from(intakeMessages)
      .where(eq(intakeMessages.id, message.id));
    if (current?.status !== "parsed") {
      await alert("Ця поправка вже не діє.");
      return "stale";
    }
    if (isRuleError(error)) {
      await alert(error.message.slice(0, 200));
      return "error";
    }
    // Замовлення змінили після картки: показуємо свіжі «було, стане» і чекаємо ще одного натискання.
    try {
      const preview = await previewChange(db, actor, orderId, change, deps.now);
      await db
        .update(intakeMessages)
        .set({ parseResult: withCorrection(message, { ...correction, before: preview.before }) })
        .where(and(eq(intakeMessages.id, message.id), eq(intakeMessages.parseStatus, "parsed")));
      const lines = diffLines(preview.before, preview.after);
      if (lines.length === 0) {
        await close(db, "rejected");
        await alert("У замовленні вже так.");
        await rewrite(await text(["У замовленні вже так: змінювати нічого."]));
        return "stale";
      }
      await alert("Замовлення тим часом змінили. Перевірте цифри й натисніть ще раз.");
      await rewrite(await text(lines), true);
      return "refreshed";
    } catch (inner) {
      if (!isRuleError(inner)) throw inner;
      await alert(inner.message.slice(0, 200));
      return "error";
    }
  }

  notifyOrderChange(db, orderId);
  await alert("Застосовано.");
  await rewrite(
    await text([...diffLines(result.before, result.after), `Застосовано: ${actor.fullName}.`]),
  );
  // Чернетка: її картка з кнопками має показувати нові дані.
  if (order.status === "draft") await refreshDraftCards(db, orderId, deps);
  await safely(() =>
    sendChangedTodayNotice(db, orderId, actor.id, { send: directSend(deps), now: deps.now }),
  );
  return "applied";
}
