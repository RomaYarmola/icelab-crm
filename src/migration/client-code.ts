import { isValidClientCode, normalizeClientCode, parseClientCode } from "@/utils/clientCode";
import { cellText } from "./cells";

/**
 * Код клієнта з таблиці (міграція B7, D23–D24). Чиста функція без бази: розбирає те, що написано в
 * клітинці, а чи зайнятий код і яку картку створювати, вирішує сам перенос.
 */

export type LegacyClientCode =
  /** У клітинці нічого немає. */
  | { kind: "empty" }
  /** Клієнт-заглушка: код 404 або позначка «Новий клієнт». */
  | { kind: "placeholder"; reason: "code_404" | "new_client_label" }
  | {
      kind: "code";
      /** Код у вигляді, як його зберігає CRM (кирилиця, велика літера). */
      code: string;
      prefix: string | null;
      number: number;
      /** Що виправили: латиницю на кирилицю чи «ТЕ» на «ВО» (D24). */
      fix: "latin_to_cyrillic" | "te_to_vo" | null;
      /** Старий код, якщо він змінився (D24: іде в примітку). */
      legacyCode: string | null;
    }
  /** Текст, який не схожий на код: у список проблем. */
  | { kind: "unknown"; text: string };

/** «ТЕ» у таблицях замінюємо на «ВО» (D24), цифри лишаються тими самими. */
const TE_PREFIX = /^ТЕ(\d+)$/;

export function parseLegacyClientCode(value: unknown): LegacyClientCode {
  const text = cellText(value);
  if (text === "") return { kind: "empty" };
  // `\b` не працює з кирилицею, тому межу слова задаємо через літери Unicode.
  if (/^новий\s+клієнт(?![\p{L}])/iu.test(text))
    return { kind: "placeholder", reason: "new_client_label" };

  const code = normalizeClientCode(text);
  if (code === "404") return { kind: "placeholder", reason: "code_404" };

  const te = TE_PREFIX.exec(code);
  if (te) {
    const moved = `ВО${te[1]}`;
    const parsed = parseClientCode(moved);
    return parsed
      ? { kind: "code", code: moved, ...parsed, fix: "te_to_vo", legacyCode: code }
      : { kind: "unknown", text };
  }

  if (!isValidClientCode(code)) return { kind: "unknown", text };
  const parsed = parseClientCode(code)!;
  // Велика літера й прибрані пробіли виправленням не вважаємо, лише заміну латиниці.
  const plain = text.toUpperCase().replace(/[\s\-._]/g, "");
  const latin = plain !== code;
  return {
    kind: "code",
    code,
    ...parsed,
    fix: latin ? "latin_to_cyrillic" : null,
    legacyCode: latin ? plain : null,
  };
}
