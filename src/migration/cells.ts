/**
 * Значення клітинок таблиць Google/Excel (міграція B7, D77). Чисті функції без бази: на вхід те, що
 * віддає читач XLSX (текст, число, `Date`, `null`), на вихід очищений текст, число або дата `YYYY-MM-DD`.
 */

/** Нерозривні та вузькі пробіли, які Google Таблиці люблять вставляти в числа й тексти. */
const ODD_SPACES = /[   ]/g;

/** Дата `YYYY-MM-DD` за UTC. Читач XLSX повертає дату клітинки як північ за UTC. */
function isoDay(date: Date): string | null {
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

/** Текст клітинки без зайвих пробілів по краях. Порожні значення дають `""`. */
export function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return isoDay(value) ?? "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  return String(value).replace(ODD_SPACES, " ").trim();
}

/** Чи клітинка порожня (нічого, порожній рядок або самі пробіли). */
export function isBlank(value: unknown): boolean {
  return cellText(value) === "";
}

/**
 * Число з клітинки: справжнє число або текст «75», «75,5», «1 234,5». Кома вважається десятковою
 * (так у таблицях пишуть кілограми й ціни). Текст із літерами («75 грн», «від 100кг») числом не
 * вважається: такі значення розбирають окремі правила.
 */
export function cellNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const text = cellText(value);
  if (!/^-?(?:\d{1,3}(?: \d{3})+|\d+)(?:[.,]\d+)?$/.test(text)) return null;
  return Number(text.replace(/ /g, "").replace(",", "."));
}

/** Найменше й найбільше число Excel, яке ще схоже на дату (1954 і 2119 роки). */
const SERIAL_MIN = 20_000;
const SERIAL_MAX = 80_000;

/** Дата з дня, місяця й року, якщо така дата існує (не 31.02). */
function realDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  const ok =
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return ok ? isoDay(date) : null;
}

/**
 * Дата `YYYY-MM-DD` з клітинки. Приймає: справжню дату, число Excel (дні від 30.12.1899), текст
 * «дд.мм.рррр», «дд.мм.рр», «дд/мм/рррр», «дд-мм-рррр» і «дд.мм» (тоді рік береться з аркуша,
 * `defaultYear`; без нього такий текст не розпізнається). Усе інше дає `null`.
 */
export function cellDate(value: unknown, defaultYear?: number): string | null {
  if (value instanceof Date) return isoDay(value);
  if (typeof value === "number") {
    if (value < SERIAL_MIN || value > SERIAL_MAX) return null;
    return isoDay(new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86_400_000));
  }
  const match = /^(\d{1,2})[./-](\d{1,2})(?:[./-](\d{2}|\d{4}))?\.?$/.exec(cellText(value));
  if (!match) return null;
  const [, day, month, yearText] = match;
  let year: number | undefined = defaultYear;
  if (yearText !== undefined)
    year = yearText.length === 2 ? 2000 + Number(yearText) : Number(yearText);
  if (year === undefined) return null;
  return realDate(year, Number(month), Number(day));
}
