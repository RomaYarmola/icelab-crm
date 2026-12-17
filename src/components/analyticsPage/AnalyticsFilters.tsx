"use client";

import { ANALYTICS_PARAMS } from "@/utils/analyticsParams";
import CustomizedSelect from "../shared/customizedSelect/CustomizedSelect";
import { useUrlParams } from "../shared/search/useUrlParams";
import { MONTH_NAMES } from "./planFactFormat";

/** Скільки місяців назад пропонувати у списках періоду (як і найдовший період, 24). */
const MONTHS_BACK = 24;

const shift = (month: string, delta: number): string => {
  const [year, mon] = month.split("-").map(Number) as [number, number];
  const index = year * 12 + (mon - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
};

const label = (month: string) =>
  `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;

/**
 * Період панелі двома списками «Січень 2026 — Грудень 2026» (D350), як у прототипі: праворуч у
 * рядку перемикача локацій. Місяці в адресі сторінки. Список: від поточного місяця на 24 назад.
 */
export default function AnalyticsFilters({
  from,
  to,
  current,
}: {
  from: string;
  to: string;
  /** Поточний місяць «2026-12»: останній у списках. */
  current: string;
}) {
  const { update } = useUrlParams();
  const months = Array.from({ length: MONTHS_BACK }, (_, index) => shift(current, -index));
  // Обраний місяць поза списком (стара адреса) теж має бути серед варіантів.
  const options = (selected: string) =>
    (months.includes(selected) ? months : [selected, ...months]).map((month) => ({
      value: month,
      label: label(month),
    }));
  return (
    <div className="flex items-center gap-2 max-md:w-full">
      <div className="min-w-0 flex-1 md:w-44 md:flex-none">
        <CustomizedSelect
          name="from"
          label="З місяця"
          isLabelHidden
          value={from}
          options={options(from)}
          onChange={(event) => update({ [ANALYTICS_PARAMS.from]: event.target.value })}
        />
      </div>
      <span aria-hidden="true" className="text-grey-muted">
        —
      </span>
      <div className="min-w-0 flex-1 md:w-44 md:flex-none">
        <CustomizedSelect
          name="to"
          label="По місяць"
          isLabelHidden
          value={to}
          options={options(to)}
          onChange={(event) => update({ [ANALYTICS_PARAMS.to]: event.target.value })}
        />
      </div>
    </div>
  );
}
