/**
 * Цикл кнопки «Оновити зараз» на екрані «Нова Пошта»: викликає крок оновлення довідників, поки не
 * прийде «готово». Коли Нова Пошта обмежує частоту запитів, чекає й продовжує з тієї самої сторінки
 * (D284). Чиста функція, щоб паузи й зупинку перевіряти тестами.
 */

export const RATE_LIMIT_WAIT_MS = 30_000;
/** Скільки спроб підряд без жодної сторінки терпимо, перш ніж зупинитися (близько 5 хвилин). */
export const MAX_EMPTY_ATTEMPTS = 10;
/** Захист від нескінченного циклу: повне завантаження це близько 140 сторінок. */
const MAX_STEPS = 600;

const STILL_LIMITED =
  "Нова Пошта досі обмежує запити. Натисніть «Оновити зараз» пізніше: продовжимо з тієї самої сторінки.";

type Step =
  | {
      ok: true;
      result: {
        status: "fresh" | "progress" | "limited" | "done";
        message: string;
        loadedPages?: number;
      };
    }
  | { ok: false; message: string };

export async function runNpSyncLoop(options: {
  step: () => Promise<Step>;
  report: (message: { text: string; ok: boolean }) => void;
  wait: (ms: number) => Promise<unknown>;
  isCancelled: () => boolean;
}): Promise<void> {
  let emptyAttempts = 0;
  for (let n = 0; n < MAX_STEPS && !options.isCancelled(); n += 1) {
    const outcome = await options.step();
    if (!outcome.ok) {
      options.report({ text: outcome.message, ok: false });
      return;
    }
    const { status, message, loadedPages = 0 } = outcome.result;
    if (status !== "limited") {
      options.report({ text: message, ok: true });
      if (status !== "progress") return;
      emptyAttempts = 0;
      continue;
    }
    emptyAttempts = loadedPages > 0 ? 0 : emptyAttempts + 1;
    if (emptyAttempts >= MAX_EMPTY_ATTEMPTS) {
      options.report({ text: STILL_LIMITED, ok: false });
      return;
    }
    options.report({ text: `${message} Не закривайте вкладку.`, ok: true });
    await options.wait(RATE_LIMIT_WAIT_MS);
  }
}
