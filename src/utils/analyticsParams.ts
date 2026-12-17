/**
 * Стан панелі аналітики в адресі (B14): період «від місяця» й «до місяця». Некоректні значення
 * замінюються на типові (з січня року до поточного місяця, як у прототипі, D331), задовгий період
 * обрізається до 24 місяців, тож ручна правка адреси не ламає екран.
 */

export const ANALYTICS_PARAMS = { tab: "tab", from: "from", to: "to" } as const;

export const ANALYTICS_TABS = [
  "panel",
  // Блоки ТЗ 6.11, яких немає на панелі прототипу (D350): разом за період, клієнти, розрізи.
  "reports",
  "boxes",
  "delivery",
  "inactive",
  "reminders",
] as const;
export type AnalyticsTab = (typeof ANALYTICS_TABS)[number];

export function parseAnalyticsTab(value: string | string[] | undefined): AnalyticsTab {
  const tab = Array.isArray(value) ? value[0] : value;
  return (ANALYTICS_TABS as readonly string[]).includes(tab ?? "")
    ? (tab as AnalyticsTab)
    : "panel";
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const MAX_SPAN = 24;

const shift = (month: string, delta: number): string => {
  const [year, mon] = month.split("-").map(Number) as [number, number];
  const index = year * 12 + (mon - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
};

type RawParams = Record<string, string | string[] | undefined>;
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export function parseAnalyticsParams(raw: RawParams, today: string): { from: string; to: string } {
  const current = today.slice(0, 7);
  const rawTo = first(raw[ANALYTICS_PARAMS.to]);
  const to = rawTo && MONTH.test(rawTo) ? rawTo : current;
  const rawFrom = first(raw[ANALYTICS_PARAMS.from]);
  let from = rawFrom && MONTH.test(rawFrom) ? rawFrom : `${to.slice(0, 4)}-01`;
  if (from > to) from = to;
  if (from < shift(to, -(MAX_SPAN - 1))) from = shift(to, -(MAX_SPAN - 1));
  return { from, to };
}
