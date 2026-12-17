"use client";

import { useUrlParam } from "../search/useUrlParam";
import SegmentedControl from "./SegmentedControl";

interface FilterChipsProps {
  /** Параметр адреси, у якому вибір (як і решта фільтрів, D47). */
  paramName: string;
  /** Підпис групи для читалок: «Роль». */
  label: string;
  /** Перший сегмент без фільтра: «Усі». */
  all: { label: string; count: number };
  options: { value: string; label: string; count: number }[];
}

/**
 * Фільтр одним перемикачем з кількістю (`.subtabs` з `.count` у прототипі, D321, D349): «Усі 9 ·
 * Менеджер 3 · Водій 0». Вибір у адресі сторінки; повторне натискання вибраного повертає «Усі».
 * Не вміщається: гортається вбік усередині перемикача.
 */
export default function FilterChips({ paramName, label, all, options }: FilterChipsProps) {
  const { value, push } = useUrlParam(paramName);
  return (
    <SegmentedControl
      label={label}
      variant="soft"
      value={value}
      onChange={(next) => push(next === value ? "" : next)}
      options={[{ value: "", ...all }, ...options].map((option) => ({
        value: option.value,
        label: (
          <>
            {option.label}
            <span className="text-small tabular-nums opacity-70">{option.count}</span>
          </>
        ),
      }))}
    />
  );
}
