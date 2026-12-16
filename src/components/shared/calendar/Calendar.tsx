"use client";

import { KeyboardEvent, useEffect, useRef, useState } from "react";
import { cn } from "@/utils/cn";
import { addDays, isIsoDate, todayIso } from "@/utils/isoDate";
import { monthTitle, shiftMonth } from "@/utils/month";
import { getIconButtonClassName } from "../buttons/buttonStyles";
import ChevronIcon from "../icons/ChevronIcon";

const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Нд"];

interface CalendarProps {
  /** Обрана дата `YYYY-MM-DD` або порожньо. */
  value: string;
  min?: string;
  max?: string;
  onSelect: (date: string) => void;
  /** Показати «Очистити» (поле не обов'язкове і дата вже є). */
  onClear?: () => void;
}

/** Дні місяця `YYYY-MM` з порожніми клітинками на початку: тиждень з понеділка. */
function monthCells(month: string): (string | null)[] {
  const first = `${month}-01`;
  const [year, number] = month.split("-").map(Number) as [number, number];
  const shift = (new Date(Date.UTC(year, number - 1, 1)).getUTCDay() + 6) % 7;
  const length = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return [
    ...Array.from({ length: shift }, () => null),
    ...Array.from({ length }, (_, index) => addDays(first, index)),
  ];
}

/**
 * Календар вибору дня (D317), як у прототипі: місяць зі стрілками, тиждень з понеділка, вихідні
 * приглушено-червоні, сьогодні обведене, обраний день з градієнтом бренду; знизу «Сьогодні»,
 * «Завтра» і, якщо можна, «Очистити». Стрілки на клавіатурі ходять по днях і тижнях.
 */
export default function Calendar({ value, min, max, onSelect, onClear }: CalendarProps) {
  const today = todayIso();
  const initial = isIsoDate(value) ? value : today;
  const [month, setMonth] = useState(initial.slice(0, 7));
  const [focused, setFocused] = useState(initial);
  const gridRef = useRef<HTMLDivElement>(null);
  const shouldFocus = useRef(false);

  const isDisabled = (date: string) => Boolean((min && date < min) || (max && date > max));

  useEffect(() => {
    if (!shouldFocus.current) return;
    shouldFocus.current = false;
    gridRef.current?.querySelector<HTMLButtonElement>(`[data-date="${focused}"]`)?.focus();
  }, [focused, month]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = addDays(focused, step);
    shouldFocus.current = true;
    setFocused(next);
    setMonth(next.slice(0, 7));
  }

  const tomorrow = addDays(today, 1);
  const quickClassName =
    "h-8.5 rounded-full bg-blue-soft px-3.5 text-caption font-semibold text-blue transition hover:bg-blue-tint disabled:opacity-45";

  return (
    <div className="flex flex-col p-2">
      <div className="mb-2.5 flex items-center gap-2">
        <button
          type="button"
          aria-label="Попередній місяць"
          onClick={() => setMonth(shiftMonth(month, -1))}
          className={getIconButtonClassName({ variant: "outline", size: "sm" })}
        >
          <ChevronIcon className="size-4.5 rotate-90" />
        </button>
        <p aria-live="polite" className="flex-1 text-center text-lead font-bold text-navy">
          {monthTitle(month)}
        </p>
        <button
          type="button"
          aria-label="Наступний місяць"
          onClick={() => setMonth(shiftMonth(month, 1))}
          className={getIconButtonClassName({ variant: "outline", size: "sm" })}
        >
          <ChevronIcon className="size-4.5 -rotate-90" />
        </button>
      </div>

      <div aria-hidden="true" className="grid grid-cols-7 gap-0.5">
        {WEEKDAYS.map((day, index) => (
          <span
            key={day}
            className={cn(
              "grid h-7 place-items-center text-small font-semibold",
              index >= 5 ? "text-status-cancelled-text/70" : "text-grey-muted",
            )}
          >
            {day}
          </span>
        ))}
      </div>
      <div ref={gridRef} onKeyDown={onKeyDown} className="grid grid-cols-7 gap-0.5">
        {monthCells(month).map((date, index) =>
          date ? (
            <button
              key={date}
              type="button"
              data-date={date}
              aria-label={`${Number(date.slice(8))} ${monthTitle(month).toLowerCase()}`}
              aria-pressed={date === value}
              aria-current={date === today ? "date" : undefined}
              tabIndex={date === focused ? 0 : -1}
              disabled={isDisabled(date)}
              onFocus={() => setFocused(date)}
              onClick={() => onSelect(date)}
              className={cn(
                "grid h-9.5 place-items-center rounded-full text-body font-medium text-navy tabular-nums transition hover:bg-ice disabled:cursor-not-allowed disabled:bg-transparent disabled:text-grey-field",
                date === today && "font-bold text-blue ring-[1.5px] ring-blue ring-inset",
                date === value &&
                  "bg-gradient-button text-white shadow-button ring-0 hover:bg-gradient-button",
              )}
            >
              {Number(date.slice(8))}
            </button>
          ) : (
            <span key={`empty-${index}`} />
          ),
        )}
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5 border-t border-grey-border pt-3">
        <button
          type="button"
          disabled={isDisabled(today)}
          onClick={() => onSelect(today)}
          className={quickClassName}
        >
          Сьогодні
        </button>
        <button
          type="button"
          disabled={isDisabled(tomorrow)}
          onClick={() => onSelect(tomorrow)}
          className={quickClassName}
        >
          Завтра
        </button>
        {onClear ? (
          <button type="button" onClick={onClear} className={quickClassName}>
            Очистити
          </button>
        ) : null}
      </div>
    </div>
  );
}
