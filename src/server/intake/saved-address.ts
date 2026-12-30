import { and, asc, eq, isNotNull, isNull } from "drizzle-orm";
import { clientAddresses } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";

/**
 * Збережена адреса нашої доставки за назвою з тексту заявки (D305). У картці клієнта адреса може мати
 * назву («Виробництво», «Склад», «Офіс Поділ»), а менеджер пише «доставка на виробництво». Тоді бот
 * бере цю адресу з картки сам, і цех, водій та карта отримують справжню адресу, а не слово.
 * Назву шукаємо в тексті в коді, а не питаємо в моделі: це точно й однаково щоразу.
 */

/** Слова перед назвою місця: «на виробництво», «до складу», «в офіс», «доставка виробництво». */
const BEFORE_PLACE = new Set([
  "на",
  "до",
  "в",
  "у",
  "по",
  "з",
  "із",
  "від",
  "біля",
  "коло",
  "доставка",
  "доставку",
]);

const tokens = (value: string): string[] =>
  value
    .toLowerCase()
    .replace(/[’`ʼ]/g, "'")
    .split(/[^\p{L}\p{N}']+/u)
    .filter(Boolean);

/** Основа слова для відмінків: «виробництво», «виробництва», «виробництві». */
const stemOf = (word: string): string => (word.length >= 6 ? word.slice(0, -1) : word);

/** Слово збігається з назвою з урахуванням відмінка (закінчення до двох літер). */
const sameWord = (word: string, key: string): boolean => {
  const stem = stemOf(key);
  return word.startsWith(stem) && word.length <= stem.length + 2;
};

/** Перше слово назви, яке шукаємо в тексті: кирилицею й від чотирьох літер («Виробництво» з «Виробництво Leoni»). */
function keyWordOf(label: string): string | null {
  return (
    tokens(label).find((word) => word.length >= 4 && /^[\p{Script=Cyrillic}']+$/u.test(word)) ??
    null
  );
}

/** Назва адреси згадана в тексті як місце: прийменник чи «доставка» і слово назви. */
export function textNamesAddress(text: string, label: string): boolean {
  const key = keyWordOf(label);
  if (!key) return false;
  const words = tokens(text);
  return words.some(
    (word, index) => index > 0 && BEFORE_PLACE.has(words[index - 1]!) && sameWord(word, key),
  );
}

/** Місце з тексту («виробництво») не каже нічого, крім назви адреси: окремий текст доставки не потрібен. */
export function placeIsOnlyLabel(place: string, label: string): boolean {
  const labelWords = tokens(label).filter((word) => word.length >= 3);
  const placeWords = tokens(place).filter((word) => !BEFORE_PLACE.has(word));
  return (
    placeWords.length > 0 &&
    placeWords.every((word) => labelWords.some((labelWord) => sameWord(word, labelWord)))
  );
}

/**
 * Адреса власної доставки клієнта, названа в тексті. Лише коли така одна: збіг із кількома адресами
 * менеджер вирішує сам.
 */
export async function pickSavedAddress(
  db: AnyPgDatabase,
  clientId: string,
  text: string,
): Promise<{ id: string; label: string } | null> {
  const rows = await db
    .select({ id: clientAddresses.id, label: clientAddresses.label })
    .from(clientAddresses)
    .where(
      and(
        eq(clientAddresses.clientId, clientId),
        eq(clientAddresses.kind, "delivery"),
        isNotNull(clientAddresses.label),
        isNull(clientAddresses.removedAt),
      ),
    )
    .orderBy(asc(clientAddresses.createdAt));
  const named = rows.filter((row) => row.label && textNamesAddress(text, row.label));
  const [only] = named;
  if (named.length !== 1 || !only?.label) return null;
  return { id: only.id, label: only.label };
}
