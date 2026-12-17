/**
 * Кілограми, ціни й суми замовлення (D53, D55). Усе рахуємо цілими числами (міліграми й копійки),
 * а не дробами: `30 × 1,1` у дробах дає 33,00000000000004, і округлення вгору помилково дало б 34.
 * Чисті функції без бази.
 */

/** Число з рядка бази («30.000», «75.00») або з поля форми з комою («30,5»). `NaN`, якщо не число. */
export function parseDecimal(value: string | number): number {
  if (typeof value === "number") return value;
  const text = value.trim().replace(",", ".");
  return /^-?[0-9]+(\.[0-9]+)?$/.test(text) ? Number(text) : Number.NaN;
}

const GRAMS = 1000;
const PERCENT_SCALE = 100;

/**
 * Скільки кг виготовити: `floor(продано × (1 + p/100))` (D53, змінено D162): 25 кг з надбавкою 10%
 * це 27, а не 28 (27,5 округлюємо вниз). Менше, ніж продано, не буває. Не більше `maxKg` (місткість
 * усіх боксів, D165). Цілі кг продажу дають ціле число; дробові (D354, лише клієнтам з позначкою)
 * рахуються з кроком 0,1 кг: 4,5 кг це 4,5, з надбавкою 10% це 4,9. `percent` від 0 до 100.
 */
export function computeKgToProduce(
  kgSold: number,
  percent: number,
  /** Скільки кг вміщають усі бокси разом (D165); `null`, якщо невідомо чи боксів немає. */
  maxKg: number | null = null,
): number {
  if (!Number.isFinite(kgSold) || kgSold <= 0) return 0;
  const percentage = Number.isFinite(percent) ? Math.min(Math.max(percent, 0), 100) : 0;
  const grams = Math.round(kgSold * GRAMS);
  // Крок округлення в грамах: цілий кілограм або 0,1 кг для дробових.
  const step = grams % GRAMS === 0 ? GRAMS : GRAMS / 10;
  const scaledPercent = Math.round(percentage * PERCENT_SCALE);
  const numerator = grams * (100 * PERCENT_SCALE + scaledPercent);
  const withExtra = Math.floor(numerator / (step * 100 * PERCENT_SCALE));
  const atLeastSold = Math.ceil(grams / step);
  // Більше, ніж вміщають бокси, не кладемо (D165), але й менше проданого не буває.
  const capped =
    maxKg !== null && Number.isFinite(maxKg) && maxKg > 0
      ? Math.min(withExtra, Math.floor(Math.round(maxKg * GRAMS) / step))
      : withExtra;
  return (Math.max(capped, atLeastSold) * step) / GRAMS;
}

/**
 * «Виготовити» для кожного виду льоду, коли їх кілька (D269). Надбавка рахується по рядку, а
 * місткість боксів спільна на все замовлення: зайве понад неї знімаємо з останніх рядків, але
 * менше проданого не буває. Для одного рядка це те саме, що `computeKgToProduce`.
 */
export function computeLinesProduce(
  kgSold: number[],
  percent: number,
  maxKg: number | null = null,
): number[] {
  if (kgSold.length === 1) return [computeKgToProduce(kgSold[0]!, percent, maxKg)];
  const result = kgSold.map((kg) => computeKgToProduce(kg, percent));
  if (maxKg === null || !Number.isFinite(maxKg) || maxKg <= 0) return result;
  let excess = result.reduce((sum, kg) => sum + kg, 0) - Math.floor(maxKg);
  for (let index = result.length - 1; index >= 0 && excess > 0; index -= 1) {
    const take = Math.min(excess, result[index]! - computeKgToProduce(kgSold[index]!, 0));
    result[index] = Math.round((result[index]! - take) * 10) / 10;
    excess = Math.round((excess - take) * 10) / 10;
  }
  return result;
}

/** Те, від чого залежить підказане «виготовити» в наявному замовленні (D53, D165). */
export type ProduceInputs = {
  clientId: string;
  kgSold: string | number;
  deliveryMethod: string;
  boxes: { boxTypeId?: string | null; clientOwnBoxId?: string | null; count: number }[];
};

/** Склад тари одним рядком: порядок і повторені рядки значення не мають, неповні пропускаємо. */
function boxesKey(boxes: ProduceInputs["boxes"]): string {
  const counts = new Map<string, number>();
  for (const box of boxes) {
    if (!(box.count > 0) || (!box.boxTypeId && !box.clientOwnBoxId)) continue;
    const key = `${box.boxTypeId ?? ""}|${box.clientOwnBoxId ?? ""}`;
    counts.set(key, (counts.get(key) ?? 0) + box.count);
  }
  return [...counts]
    .map(([key, count]) => `${key}|${count}`)
    .sort()
    .join(";");
}

/**
 * Чи змінилось те, від чого залежить «виготовити». Однаково рахують форма й сервер: форма надсилає кг,
 * спосіб отримання й тару при кожному збереженні, тож порівнюємо значення, а не надіслані поля.
 */
export function produceInputsChanged(before: ProduceInputs, after: ProduceInputs): boolean {
  return (
    before.clientId !== after.clientId ||
    parseDecimal(before.kgSold) !== parseDecimal(after.kgSold) ||
    before.deliveryMethod !== after.deliveryMethod ||
    boxesKey(before.boxes) !== boxesKey(after.boxes)
  );
}

/** Сума позиції: `round(кількість × ціна, 2)`, у гривнях рядком «2250.00» (як рахує база, D12). */
export function lineAmount(qty: number, pricePerUnit: number): string {
  const grams = Math.round(qty * GRAMS);
  const kopecks = Math.round(pricePerUnit * 100);
  return formatKopecks(Math.round((grams * kopecks) / GRAMS));
}

/** Сума замовлення: сума позицій (суми вже округлені до копійки). */
export function sumAmounts(amounts: (string | number)[]): string {
  const total = amounts.reduce<number>(
    (sum, amount) => sum + Math.round(parseDecimal(amount) * 100),
    0,
  );
  return formatKopecks(total);
}

/** Копійки в гривні з двома знаками: 225000 дає «2250.00». */
export function formatKopecks(kopecks: number): string {
  const sign = kopecks < 0 ? "-" : "";
  const abs = Math.abs(kopecks);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}
