import { addDays } from "./isoDate";

/** Дні тижня графіка за ISO: 1 понеділок … 7 неділя. */
export const WEEKDAYS = [
  { value: 1, label: "Пн" },
  { value: 2, label: "Вт" },
  { value: 3, label: "Ср" },
  { value: 4, label: "Чт" },
  { value: 5, label: "Пт" },
  { value: 6, label: "Сб" },
  { value: 7, label: "Нд" },
] as const;

/** На скільки днів наперед графік тримає замовлення створеними (замовник: місяць). */
export const SCHEDULE_DAYS_AHEAD = 31;

export function isoWeekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
}

/** [1, 3, 5] → «Пн, Ср, Пт». */
export function formatWeekdays(days: readonly number[]): string {
  return WEEKDAYS.filter((day) => days.includes(day.value))
    .map((day) => day.label)
    .join(", ");
}

/** Минулий тиждень від понеділка до неділі: з нього роблять графік (D297). */
export function previousWeek(today: string): { from: string; to: string } {
  const from = addDays(today, -(isoWeekday(today) - 1) - 7);
  return { from, to: addDays(from, 6) };
}

/** Дати графіка: з завтра на місяць уперед у вибрані дні тижня, не пізніше `until`. */
export function scheduleDates(
  weekdays: readonly number[],
  today: string,
  until: string | null = null,
): string[] {
  const dates: string[] = [];
  for (let ahead = 1; ahead <= SCHEDULE_DAYS_AHEAD; ahead += 1) {
    const date = addDays(today, ahead);
    if (until && date > until) break;
    if (weekdays.includes(isoWeekday(date))) dates.push(date);
  }
  return dates;
}
