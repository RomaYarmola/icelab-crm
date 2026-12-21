"use client";

import { ReactNode } from "react";
import { cn } from "@/utils/cn";

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  /** Підпис для читалок, коли в `label` лише значок. */
  ariaLabel?: string;
}

interface SegmentedControlProps<T extends string> {
  /** Підпис групи для екранних читалок: «Порядок карток», «Валюта». */
  label: string;
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /**
   * На всю ширину: сегменти ділять її порівну. `phone`: так лише на телефоні, ширше за шириною
   * підписів (дні замовлень, D346: «Тиждень» і календар не ховаються за край).
   */
  fullWidth?: boolean | "phone";
  /**
   * `accent`: вибраний з градієнтом (режими екрана). `soft`: вибраний на світло-блакитному тлі,
   * для фільтра днів над списком, як у прототипі (D324).
   */
  variant?: "accent" | "soft";
  className?: string;
}

/**
 * Вибір одного з кількох режимів одного екрана (D313): порядок, вигляд, валюта. Біла «таблетка»
 * з рамкою, вибраний сегмент з градієнтом основної кнопки. Сегмент 36 px, зона натискання 44 px.
 * Дні над списком замовлень теж сегментами (`soft`, D324).
 */
export default function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
  fullWidth = false,
  variant = "accent",
  className,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        "inline-flex h-11 max-w-full shrink-0 items-center gap-0.5 overflow-x-auto rounded-full border border-grey-field bg-white p-1 [scrollbar-width:none]",
        fullWidth === true && "flex w-full",
        fullWidth === "phone" && "max-md:flex max-md:w-full",
        className,
      )}
    >
      {options.map((option) => {
        const isActive = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={isActive}
            aria-label={option.ariaLabel}
            onClick={() => onChange(option.value)}
            className={cn(
              "relative inline-flex h-full shrink-0 items-center justify-center gap-1.5 rounded-full px-3 text-button whitespace-nowrap transition after:absolute after:inset-x-0 after:-inset-y-1",
              fullWidth === true && "flex-1",
              fullWidth === "phone" && "max-md:flex-auto max-md:px-2 max-md:text-small",
              isActive
                ? variant === "soft"
                  ? "bg-blue-tint font-semibold text-navy"
                  : "bg-gradient-button text-white"
                : "text-grey-text hover:bg-ice hover:text-navy",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
