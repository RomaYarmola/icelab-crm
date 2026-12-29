import { kyivLocalToDate } from "./statement-file";

/**
 * Та сама операція з двох джерел (B13): виписка з API і файл із програми банку. Спільного номера в
 * них немає, тож упізнаємо за сумою й часом. У файлі часто лише дата: такий платіж записано
 * київською північчю, і його порівнюємо за днем.
 */

const NEAR_MS = 60_000;
const DAY_MS = 86_400_000;

const kyivDayOf = (at: Date): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Kyiv" }).format(at);

/** Без часу: рівно київська північ. */
function isDateOnly(at: Date): boolean {
  const [y, m, d] = kyivDayOf(at).split("-").map(Number) as [number, number, number];
  return kyivLocalToDate(y, m, d).getTime() === at.getTime();
}

export type OperationLike = {
  amountKopecks: number;
  occurredAt: Date;
  description: string | null;
};

function isSameOperation(a: OperationLike, b: OperationLike): boolean {
  if (a.amountKopecks !== b.amountKopecks) return false;
  if (Math.abs(a.occurredAt.getTime() - b.occurredAt.getTime()) <= NEAR_MS) return true;
  return (
    (isDateOnly(a.occurredAt) || isDateOnly(b.occurredAt)) &&
    kyivDayOf(a.occurredAt) === kyivDayOf(b.occurredAt)
  );
}

const text = (value: string | null) => (value ?? "").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Знаходить серед записаних платежів ту саму операцію. Кілька однакових сум за день: спершу з тим
 * самим описом, потім найближча за часом. Знайдений платіж відповідає лише одній операції, тож
 * прибрати його зі списку має той, хто викликає.
 */
export function findSameOperation<T extends OperationLike>(
  operation: OperationLike,
  known: readonly T[],
): T | null {
  const distance = (item: T) =>
    Math.abs(item.occurredAt.getTime() - operation.occurredAt.getTime()) +
    (text(item.description) === text(operation.description) ? 0 : 2 * DAY_MS);
  return (
    known
      .filter((item) => isSameOperation(operation, item))
      .sort((a, b) => distance(a) - distance(b))[0] ?? null
  );
}

/** Межі пошуку в базі: доба навколо операцій вміщає і той самий київський день, і хвилину. */
export function searchWindow(times: readonly Date[]): { from: Date; to: Date } {
  const ms = times.map((time) => time.getTime());
  return { from: new Date(Math.min(...ms) - DAY_MS), to: new Date(Math.max(...ms) + DAY_MS) };
}
