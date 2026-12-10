import { formatClientCode } from "@/utils/clientCode";
import { cellText } from "./cells";
import { parseLegacyClientCode, type LegacyClientCode } from "./client-code";

/**
 * Зведення клієнтів Києва й Львова в одну базу (міграція B7, D23–D24). Чисті функції без бази: на
 * вхід рядки списків клієнтів обох таблиць, на вихід план карток (остаточні коди), відповідність
 * «місто + старий код → остаточний код» для замовлень і список того, що показати Роману на звірку.
 *
 * Правила:
 *  - київські коди лишаються, львівські обробляємо після київських;
 *  - той самий код двічі в одному списку це один клієнт (ТЗ §10.1): дані першого рядка, телефони
 *    другого дописуються;
 *  - «АА35 Новий клієнт» (назва замість клієнта) це заглушка, як і 404 (ТЗ §10.1);
 *  - той самий код у Києві й Львові: якщо це той самий клієнт (збігається назва або телефон), рядки
 *    зводяться в одну картку, інакше пізніший рядок отримує наступний вільний номер у своєму
 *    префіксі (найбільший у префіксі плюс 1, як видає CRM, D42), старий код іде в примітку;
 *  - «ТЕ» уже замінено на «ВО» розбором коду; якщо цей код зайнятий іншим клієнтом, діє те саме правило;
 *  - різні коди з однаковим телефоном чи назвою НЕ зводимо, лише позначаємо «можливий дубль».
 */

export type SourceLocation = "kyiv" | "lviv";

export type LegacyClientRow = {
  location: SourceLocation;
  /** Номер рядка на аркуші, з 1. */
  rowNumber: number;
  /** Код із клітинки, уже розібраний `parseLegacyClientCode`. */
  code: LegacyClientCode;
  name: string;
  /** Телефони у вигляді E.164. */
  phones: readonly string[];
};

export type CardSource = {
  location: SourceLocation;
  rowNumber: number;
  /** Код, як він був у таблиці після нормалізації (для ТЕ це код до заміни на ВО). */
  legacyCode: string;
};

export type PlannedClient = {
  /** Остаточний код картки в CRM. */
  code: string;
  name: string;
  phones: string[];
  /** Старі коди, які треба записати в примітку (ТЕ→ВО, перенумерування). */
  legacyCodes: string[];
  sources: CardSource[];
};

export type ClientReview =
  /** Код зайнятий іншим клієнтом: пізніший отримав новий (D23). */
  | { kind: "renumbered"; location: SourceLocation; rowNumber: number; from: string; to: string }
  /** Той самий клієнт у двох рядках зведено в одну картку (D23: Роман перевіряє). */
  | { kind: "merged"; code: string; rows: CardSource[]; by: "name" | "phone" | "same_list" }
  /** Різні коди, але збігається телефон чи назва: не зводимо, питаємо. */
  | { kind: "possible_duplicate"; codes: [string, string]; by: "name" | "phone" }
  | { kind: "missing_code"; location: SourceLocation; rowNumber: number; name: string }
  | { kind: "unknown_code"; location: SourceLocation; rowNumber: number; text: string };

export type ClientPlan = {
  cards: PlannedClient[];
  /** Ключ `місто:старий код` → остаточний код картки. */
  codeMap: Map<string, string>;
  reviews: ClientReview[];
  /** Скільки рядків це заглушка (404 чи «Новий клієнт»): окремої картки не створюємо. */
  placeholderRows: number;
  /** Ключі `місто:код`, за якими в списку стоїть «Новий клієнт»: замовлення з ними це заглушка. */
  placeholderKeys: Set<string>;
};

/** Назва для порівняння: малі літери, без лапок і розділових знаків, пробіли стиснуті. */
export function normalizeClientName(value: unknown): string {
  return cellText(value)
    .toLowerCase()
    .replace(/[«»"“”„'`´’ʼ‘.,;:()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function codeKey(location: SourceLocation, code: string): string {
  return `${location}:${code}`;
}

function sharedPhone(a: readonly string[], b: readonly string[]): boolean {
  return a.some((phone) => b.includes(phone));
}

/** Чи рядок і картка це той самий клієнт, і за чим це видно. Порожні назви не збігаються. */
function matchBy(card: PlannedClient, row: LegacyClientRow): "name" | "phone" | null {
  const name = normalizeClientName(row.name);
  if (name !== "" && name === normalizeClientName(card.name)) return "name";
  if (sharedPhone(card.phones, row.phones)) return "phone";
  return null;
}

export function planClients(rows: readonly LegacyClientRow[]): ClientPlan {
  // Київ раніше за Львів, усередині міста за порядком рядків: перший власник коду його зберігає.
  const ordered = [...rows].sort(
    (a, b) =>
      (a.location === b.location ? 0 : a.location === "kyiv" ? -1 : 1) || a.rowNumber - b.rowNumber,
  );

  // Найбільший номер у кожному префіксі за всіма кодами таблиць, щоб новий номер не зіткнувся
  // з кодом, який хтось ще тримає далі в списку.
  const highest = new Map<string, number>();
  for (const row of ordered) {
    if (row.code.kind !== "code") continue;
    const key = row.code.prefix ?? "";
    highest.set(key, Math.max(highest.get(key) ?? 0, row.code.number));
  }
  const allocate = (prefix: string | null): string => {
    const key = prefix ?? "";
    let next = (highest.get(key) ?? 0) + 1;
    // 404 зарезервований за заглушкою й серед цифрових кодів не видається.
    if (prefix === null && next === 404) next += 1;
    highest.set(key, next);
    return formatClientCode(prefix, next);
  };

  const cards = new Map<string, PlannedClient>();
  const codeMap = new Map<string, string>();
  const reviews: ClientReview[] = [];
  let placeholderRows = 0;
  const placeholderKeys = new Set<string>();

  // Одна позиція на картку: якщо рядків більше двох, оновлюємо наявну.
  const mergeInto = (
    card: PlannedClient,
    row: LegacyClientRow,
    source: CardSource,
    by: "name" | "phone" | "same_list",
    oldCode: string | null,
  ) => {
    for (const phone of row.phones) if (!card.phones.includes(phone)) card.phones.push(phone);
    card.sources.push(source);
    if (oldCode && !card.legacyCodes.includes(oldCode)) card.legacyCodes.push(oldCode);
    const merged: ClientReview = { kind: "merged", code: card.code, rows: [...card.sources], by };
    const existing = reviews.findIndex((r) => r.kind === "merged" && r.code === card.code);
    if (existing >= 0) reviews[existing] = merged;
    else reviews.push(merged);
  };

  for (const row of ordered) {
    const parsed = row.code;
    if (parsed.kind === "placeholder") {
      placeholderRows++;
      continue;
    }
    if (parsed.kind === "empty") {
      reviews.push({
        kind: "missing_code",
        location: row.location,
        rowNumber: row.rowNumber,
        name: row.name,
      });
      continue;
    }
    if (parsed.kind === "unknown") {
      reviews.push({
        kind: "unknown_code",
        location: row.location,
        rowNumber: row.rowNumber,
        text: parsed.text,
      });
      continue;
    }

    const key = codeKey(row.location, parsed.code);
    if (/^новий\s+клієнт(?![\p{L}])/iu.test(row.name)) {
      placeholderRows++;
      placeholderKeys.add(key);
      continue;
    }

    const original = parsed.fix === "te_to_vo" ? (parsed.legacyCode ?? parsed.code) : parsed.code;
    const teCode = parsed.fix === "te_to_vo" ? original : null;
    const source: CardSource = {
      location: row.location,
      rowNumber: row.rowNumber,
      legacyCode: original,
    };

    // Той самий код уже був у цьому ж списку: той самий клієнт, навіть якщо картку перенумерували.
    const earlier = cards.get(codeMap.get(key) ?? "");
    if (earlier) {
      mergeInto(earlier, row, source, matchBy(earlier, row) ?? "same_list", teCode);
      continue;
    }

    const holder = cards.get(parsed.code);
    if (!holder) {
      cards.set(parsed.code, {
        code: parsed.code,
        name: row.name,
        phones: [...new Set(row.phones)],
        legacyCodes: teCode ? [teCode] : [],
        sources: [source],
      });
      codeMap.set(key, parsed.code);
      continue;
    }

    const by = matchBy(holder, row);
    if (by) {
      mergeInto(holder, row, source, by, teCode);
      codeMap.set(key, holder.code);
      continue;
    }

    const code = allocate(parsed.prefix);
    cards.set(code, {
      code,
      name: row.name,
      phones: [...new Set(row.phones)],
      legacyCodes: [original],
      sources: [source],
    });
    codeMap.set(key, code);
    reviews.push({
      kind: "renumbered",
      location: row.location,
      rowNumber: row.rowNumber,
      from: original,
      to: code,
    });
  }

  reviews.push(...possibleDuplicates([...cards.values()]));
  return { cards: [...cards.values()], codeMap, reviews, placeholderRows, placeholderKeys };
}

/** Пари карток з різними кодами, де збігається телефон чи назва. Кожна пара один раз. */
function possibleDuplicates(cards: readonly PlannedClient[]): ClientReview[] {
  const found: ClientReview[] = [];
  for (let i = 0; i < cards.length; i++) {
    for (let j = i + 1; j < cards.length; j++) {
      const a = cards[i]!;
      const b = cards[j]!;
      const name = normalizeClientName(a.name);
      const by =
        name !== "" && name === normalizeClientName(b.name)
          ? "name"
          : sharedPhone(a.phones, b.phones)
            ? "phone"
            : null;
      if (by) found.push({ kind: "possible_duplicate", codes: [a.code, b.code], by });
    }
  }
  return found;
}

export type OrderClientRef =
  /** Клієнт є в списках: остаточний код картки. */
  | { kind: "client"; code: string; crossLocation: boolean }
  /** Заглушка: 404 або «Новий клієнт». */
  | { kind: "placeholder" }
  /** Не вдалося знайти клієнта: створюємо картку «уточнити» і показуємо в списку на звірку. */
  | { kind: "clarify"; reason: "empty" | "unparsed" | "not_in_lists"; text: string };

/**
 * Клієнт замовлення за кодом з аркуша. Шукаємо спершу серед клієнтів міста, чий це аркуш (львівські
 * коди могли змінитися), потім серед клієнтів іншого міста (клієнти спільні, D23); такий збіг
 * позначаємо `crossLocation`, щоб він потрапив до списку на звірку.
 */
export function resolveOrderClient(
  location: SourceLocation,
  rawCode: unknown,
  plan: Pick<ClientPlan, "codeMap" | "placeholderKeys">,
): OrderClientRef {
  const parsed = parseLegacyClientCode(rawCode);
  if (parsed.kind === "placeholder") return { kind: "placeholder" };
  if (parsed.kind === "empty") return { kind: "clarify", reason: "empty", text: "" };
  if (parsed.kind === "unknown") {
    return { kind: "clarify", reason: "unparsed", text: parsed.text };
  }

  if (plan.placeholderKeys.has(codeKey(location, parsed.code))) return { kind: "placeholder" };
  const own = plan.codeMap.get(codeKey(location, parsed.code));
  if (own) return { kind: "client", code: own, crossLocation: false };
  const otherLocation: SourceLocation = location === "kyiv" ? "lviv" : "kyiv";
  const other = plan.codeMap.get(codeKey(otherLocation, parsed.code));
  if (other) return { kind: "client", code: other, crossLocation: true };
  return { kind: "clarify", reason: "not_in_lists", text: parsed.code };
}
