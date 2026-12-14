/**
 * Вікно часу замовлення (`orders.time_window`, текст) для вибору зі списків: один час «11:00» або
 * проміжок «10:00-14:00». Записи з сайту й Telegram бувають довільними, їх цей розбір не чіпає.
 */
export type TimeWindow = { from: string; to: string };

/** Перший час у списку, хвилин від опівночі, і крок списку. */
const FIRST_MINUTE = 6 * 60;
const STEP_MINUTES = 30;

const TIME = String.raw`([01]?\d|2[0-3])(?:[:.]([0-5]\d))?`;
const WINDOW = new RegExp(`^${TIME}(?:\\s*[-–—]\\s*${TIME})?$`);

const toTime = (hours?: string, minutes?: string) =>
  hours ? `${hours.padStart(2, "0")}:${minutes ?? "00"}` : "";

/** «10-12», «10:00 – 12:00» чи «11:00» → час «з» і «до»; `null`, якщо це інший текст. */
export function parseTimeWindow(value: string): TimeWindow | null {
  const match = value.trim().match(WINDOW);
  if (!match) return null;
  return { from: toTime(match[1], match[2]), to: toTime(match[3], match[4]) };
}

export function formatTimeWindow({ from, to }: TimeWindow): string {
  if (!from) return "";
  return to ? `${from}-${to}` : from;
}

/** Час для списку: кожні пів години з 06:00 і вже записаний, якщо його серед них немає. */
export function timeOptions(extra: string[]): string[] {
  const times = new Set(extra.filter(Boolean));
  for (let minute = FIRST_MINUTE; minute < 24 * 60; minute += STEP_MINUTES) {
    times.add(toTime(String(Math.floor(minute / 60)), String(minute % 60).padStart(2, "0")));
  }
  return [...times].sort();
}
