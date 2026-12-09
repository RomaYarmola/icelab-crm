import { normalizePhone } from "@/utils/phone";
import { cellNumber, cellText } from "./cells";

/**
 * Поля клієнта з таблиць (міграція B7, D23–D27, D81). Чисті функції без бази: на вхід клітинка, на
 * вихід значення для CRM і позначка, чи треба рядок показати Роману на звірку.
 */

// ---------- Ціна клієнта (D81) ----------

export type ClientPrice =
  /** Клітинка порожня: ціни клієнта немає, діє прайс. */
  | { kind: "empty" }
  /** Одне число: це базова ціна. */
  | { kind: "price"; price: number }
  /** Текст із кількома цінами чи умовами («63 від 100кг…»): перша ціна, увесь текст у примітку, рядок у список «ціну уточнити». */
  | { kind: "complex"; price: number; note: string }
  /** У тексті немає жодної ціни або число не схоже на ціну: у примітку, рядок у список «ціну уточнити». */
  | { kind: "unparsed"; note: string };

/** Ціна за кілограм вища чи нижча за ці межі це, найімовірніше, не ціна, а помилка. */
const MIN_PRICE = 1;
const MAX_PRICE = 1000;

export function parseClientPrice(value: unknown): ClientPrice {
  const text = cellText(value);
  if (text === "") return { kind: "empty" };

  const plain = cellNumber(value);
  if (plain !== null) {
    return plain >= MIN_PRICE && plain <= MAX_PRICE
      ? { kind: "price", price: plain }
      : { kind: "unparsed", note: text };
  }

  // «75 грн», «75грн/кг» теж проста ціна, а «63 від 100кг, 60 від 200» ні.
  const numbers = [...text.matchAll(/\d+(?:[.,]\d+)?/g)].map((m) => Number(m[0].replace(",", ".")));
  const isSimple =
    numbers.length === 1 && /^\d+(?:[.,]\d+)?\s*(?:грн|uah|₴)?\s*(?:\/\s*кг)?\.?$/i.test(text);
  const first = numbers[0];
  if (first === undefined || first < MIN_PRICE || first > MAX_PRICE) {
    return { kind: "unparsed", note: text };
  }
  return isSimple ? { kind: "price", price: first } : { kind: "complex", price: first, note: text };
}

// ---------- Телефони й адреси (ТЗ §10.1) ----------

/**
 * Українські телефони в довільному тексті: `+380…`, `380…`, `0XX…`, з пробілами, дужками й дефісами.
 * Повертає номери у вигляді E.164 без повторів і текст без них (його можна вважати адресою чи нотаткою).
 */
export function extractPhones(value: unknown): { phones: string[]; rest: string } {
  const text = cellText(value);
  const candidate = /(?:\+?\s*38[\s\-()]*)?0[\s\-()]*\d{2}(?:[\s\-()]*\d){7}/g;
  const phones: string[] = [];
  for (const match of text.matchAll(candidate)) {
    const phone = normalizePhone(match[0]);
    if (phone !== null && !phones.includes(phone)) phones.push(phone);
  }
  const rest = text
    .replace(candidate, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,;:()-]+|[\s,;:()-]+$/g, "")
    .trim();
  return { phones, rest };
}

export type AddressKind = "delivery" | "np_warehouse" | "np_address" | "bus";

/**
 * Тип адреси за словами. «Нова Пошта»/«НП» з відділенням чи номером це відділення, з кур'єром чи
 * адресою це доставка кур'єром НП, автобус чи маршрутка це `bus`, решта звичайна адреса доставки.
 */
export function classifyAddress(value: unknown): AddressKind {
  const text = cellText(value).toLowerCase();
  const np = /(?:^|[^а-яіїєґa-z])нп(?:[^а-яіїєґa-z]|$)|нова\s*пошта|new\s*post/.test(text);
  if (np) {
    return /кур'?єр|адресн|під'?їзд|квартир|кв\./.test(text) ? "np_address" : "np_warehouse";
  }
  if (/відділен|поштомат|№\s*\d+/.test(text)) return "np_warehouse";
  if (/автобус|маршрутк/.test(text)) return "bus";
  return "delivery";
}

// ---------- Довідники клієнта ----------

export type ClientStatusCode = "active" | "warm" | "in_mind" | "paused" | "irrelevant";

/** Статус клієнта (CRM: коди з `CLIENT_STATUSES`). Порожнє й невідоме дають `null` для списку на звірку. */
export function parseClientStatus(value: unknown): ClientStatusCode | null {
  switch (cellText(value).toLowerCase()) {
    case "активний":
      return "active";
    case "підігрітий":
      return "warm";
    case "має на увазі":
      return "in_mind";
    case "пауза":
      return "paused";
    case "неактуально":
    case "не актуально":
      return "irrelevant";
    default:
      return null;
  }
}

/**
 * Менеджери з таблиць, як їх пишуть у клітинках. «Влад» це Владислав Литвиненко (відповідь Романа
 * 09.12.2026, D281). Чи є профіль у CRM, цей розбір не знає: перенос шукає профіль за ім'ям, а якщо
 * його ще немає (для Влада Роман не передав доступ), менеджера не вказує, а ім'я пише в примітку.
 */
export const KNOWN_MANAGERS = ["Олексій", "Роман", "Дарина", "Влад"] as const;
export type KnownManager = (typeof KNOWN_MANAGERS)[number];

/** Повні імена, якщо вони відомі: для пошуку профілю. */
export const MANAGER_FULL_NAMES: Partial<Record<KnownManager, string>> = {
  Влад: "Владислав Литвиненко",
};

export type ManagerName =
  | { kind: "empty" }
  | { kind: "known"; name: KnownManager }
  /** Невідоме ім'я: менеджера не вказуємо, ім'я пишемо в примітку. */
  | { kind: "unknown"; text: string };

export function parseManagerName(value: unknown): ManagerName {
  const text = cellText(value);
  if (text === "") return { kind: "empty" };
  const found = KNOWN_MANAGERS.find((name) => name.toLowerCase() === text.toLowerCase());
  return found ? { kind: "known", name: found } : { kind: "unknown", text };
}

export type ApplicationCode =
  "logistics" | "heavy_smoke" | "cleaning" | "bar" | "kids_parties" | "freezing" | "other";

/**
 * Застосування (довідник CRM). Написання бувають різні («бар» і «Бар», «дитячі св`ята»): зводимо за
 * ключовими словами. Усе невідоме стає «Інше», оригінал іде в примітку.
 */
export function parseApplication(value: unknown): { code: ApplicationCode | null; text: string } {
  const text = cellText(value);
  if (text === "") return { code: null, text };
  const lower = text.toLowerCase().replace(/[`´’ʼ‘]/g, "'");
  const code: ApplicationCode = /логіст/.test(lower)
    ? "logistics"
    : /важк\S*\s*дим|^дим$/.test(lower)
      ? "heavy_smoke"
      : /чист/.test(lower)
        ? "cleaning"
        : /^бар(?![\p{L}])|(?<![\p{L}])бар(?![\p{L}])|кафе|ресторан/u.test(lower)
          ? "bar"
          : /дитяч|св'?ят/.test(lower)
            ? "kids_parties"
            : /замороз/.test(lower)
              ? "freezing"
              : "other";
  return { code, text };
}

export type SourceCode = "site" | "instagram" | "phone" | "other";

/** «Канал» львівського списку клієнтів у джерело CRM. Невідоме (наприклад, Olx) це «Інше», слово іде в примітку. */
export function parseSourceChannel(value: unknown): { code: SourceCode | null; text: string } {
  const text = cellText(value);
  if (text === "") return { code: null, text };
  const lower = text.toLowerCase();
  const code: SourceCode = /instagram|інстаграм|інста/.test(lower)
    ? "instagram"
    : /дзвін|телефон|phone/.test(lower)
      ? "phone"
      : /сайт|site/.test(lower)
        ? "site"
        : "other";
  return { code, text };
}
