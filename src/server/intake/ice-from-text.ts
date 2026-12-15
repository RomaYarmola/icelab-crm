import type { ParseResult } from "./schema";

/**
 * Перевірка типу льоду за самим текстом заявки (D304). Модель Claude інколи помиляється з типом, хоча
 * його названо чітко: 15.12.2026 на «200кг 3мм» вона повернула «2 мм» і написала «Лід 3 мм у списку
 * немає», хоча тип є в довіднику. Тому після відповіді моделі код сам шукає в тексті назви типів
 * з довідника. Текст заявки надійніший за вгадування: назвали рівно один тип із довідника, а модель
 * поставила інший чи нічого, береться названий. Коли в тексті кілька типів або жодного, нічого
 * не змінюємо.
 */

export type IceTypeRef = { code: string; name: string };

/** Тип «N мм»: у тексті «3мм», «3 мм», «3-мм», «3MM», «3-ка». Число не частина більшого («13мм», «1.3 мм»). */
function numericPattern(name: string): RegExp | null {
  const match = /^\s*(\d{1,3})\s*мм\s*$/iu.exec(name);
  if (!match) return null;
  const n = match[1];
  return new RegExp(
    `(?<![\\d.,])${n}\\s*-?\\s*(?:мм|mm|мm|mм)(?![\\p{L}\\d])|(?<![\\d.,])${n}-?(?:ка|ки|ку|ці|кою)(?![\\p{L}\\d])`,
    "iu",
  );
}

/** Тип «Блок»: «блок», «блоки», «блоків». Слово може бути й не про лід, тому такий тип слабший. */
function blockPattern(name: string): RegExp | null {
  if (!/^\s*блок\s*$/iu.test(name)) return null;
  return /(?<![\p{L}\d])блок(?:и|ів|ами|ом|у|а)?(?![\p{L}\d])/iu;
}

type Matcher = { code: string; pattern: RegExp; weak: boolean };

function matchersFor(types: IceTypeRef[]): Matcher[] {
  const result: Matcher[] = [];
  for (const type of types) {
    const numeric = numericPattern(type.name);
    if (numeric) {
      result.push({ code: type.code, pattern: numeric, weak: false });
      continue;
    }
    const block = blockPattern(type.name);
    if (block) result.push({ code: type.code, pattern: block, weak: true });
  }
  return result;
}

/** Коди типів із довідника, названі в тексті. Типи з незвичною назвою не розпізнаємо. */
export function iceCodesInText(text: string, types: IceTypeRef[]): string[] {
  return matchersFor(types)
    .filter((matcher) => matcher.pattern.test(text))
    .map((matcher) => matcher.code);
}

/** Зауваження моделі про те, що названого типу немає в списку. */
const ABSENT = /(?:у|в)\s+(?:списку|довіднику|переліку)|не знайден|невідом|не розпізнан/iu;

/**
 * Зводить відповідь моделі з текстом заявки. Названий у тексті тип із довідника:
 * - модель не вказала тип: ставимо його;
 * - модель вказала інший: для «N мм» ставимо названий, для слабкого «Блок» лишаємо відповідь моделі;
 * - у «Неясно» прибираємо зауваження, що саме цього типу немає в списку.
 */
export function reconcileIceType(
  text: string,
  parsed: ParseResult,
  types: IceTypeRef[],
): ParseResult {
  const matchers = matchersFor(types);
  const named = matchers.filter((matcher) => matcher.pattern.test(text));
  if (named.length !== 1) return parsed;
  const [found] = named;
  if (!found) return parsed;

  const present = [parsed.ice_type, ...(parsed.extra_ice ?? []).map((line) => line.ice_type)];
  let iceType = parsed.ice_type;
  if (!present.includes(found.code)) {
    if (parsed.ice_type === null || !found.weak) iceType = found.code;
    else return parsed;
  }

  const unclear = parsed.unclear.filter((note) => !(found.pattern.test(note) && ABSENT.test(note)));
  if (iceType === parsed.ice_type && unclear.length === parsed.unclear.length) return parsed;
  return { ...parsed, ice_type: iceType, unclear };
}
