"use client";

import { useId } from "react";
import { cn } from "@/utils/cn";
import { fieldLabelClassName } from "./fieldStyles";

export interface ChoiceOption {
  value: string;
  label: string;
}

interface ChoiceGroupProps {
  /** Ім'я поля у формі; вибране значення надсилається, як у звичайного списку. */
  name: string;
  label: string;
  options: ChoiceOption[];
  value: string;
  onChange: (value: string) => void;
  /** `md`: «таблетки» 40 px у формі; `lg`: великі кнопки на всю ширину (сканер водія). */
  size?: "md" | "lg";
  isLabelHidden?: boolean;
  disabled?: boolean;
  className?: string;
}

/**
 * Вибір одного з кількох варіантів «таблетками» (D317), коли варіантів мало і їх варто бачити
 * одразу: спосіб доставки, режим сканера. Обраний з градієнтом бренду, як `.choice` у прототипі.
 * Усередині звичайні радіокнопки: стрілки перемикають, фокус видно кільцем.
 */
export default function ChoiceGroup({
  name,
  label,
  options,
  value,
  onChange,
  size = "md",
  isLabelHidden = false,
  disabled = false,
  className,
}: ChoiceGroupProps) {
  const id = useId();
  return (
    <fieldset
      disabled={disabled}
      aria-labelledby={`${id}-label`}
      className={cn("flex min-w-0 flex-col gap-1.5 border-0 p-0", className)}
    >
      <span id={`${id}-label`} className={cn(fieldLabelClassName, isLabelHidden && "sr-only")}>
        {label}
      </span>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label key={option.value} className={cn("relative", size === "lg" && "flex-auto")}>
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
              className="peer sr-only"
            />
            <span
              className={cn(
                "flex cursor-pointer items-center justify-center rounded-full border border-grey-field bg-white text-navy transition hover:border-blue",
                "peer-checked:border-transparent peer-checked:bg-gradient-button peer-checked:text-white peer-checked:shadow-button",
                "peer-focus-visible:shadow-focus peer-disabled:cursor-default peer-disabled:opacity-45",
                size === "lg" ? "min-h-13 px-3 text-lead font-bold" : "h-10 px-4 text-button",
              )}
            >
              {option.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
