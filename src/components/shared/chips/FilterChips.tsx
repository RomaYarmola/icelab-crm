"use client";

import { useUrlParam } from "../search/useUrlParam";
import Chip from "./Chip";

interface FilterChipsProps {
  /** Параметр адреси, у якому вибір (як і решта фільтрів, D47). */
  paramName: string;
  /** Підпис групи для читалок: «Роль». */
  label: string;
  /** Перша «таблетка» без фільтра: «Усі». */
  all: { label: string; count: number };
  options: { value: string; label: string; count: number }[];
}

/**
 * Фільтр «таблетками» з кількістю (`.subtabs` з `.count` у прототипі, D321): «Усі 9 · Менеджер 3».
 * Вибір у адресі сторінки; повторне натискання вибраної повертає «Усі».
 */
export default function FilterChips({ paramName, label, all, options }: FilterChipsProps) {
  const { value, push } = useUrlParam(paramName);
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {[{ value: "", ...all }, ...options].map((option) => (
        <Chip
          key={option.value || "all"}
          selected={value === option.value}
          onClick={() => push(value === option.value ? "" : option.value)}
        >
          {option.label}
          <span className="text-small tabular-nums opacity-70">{option.count}</span>
        </Chip>
      ))}
    </div>
  );
}
