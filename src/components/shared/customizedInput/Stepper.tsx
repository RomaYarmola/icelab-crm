"use client";

import { InputHTMLAttributes, useId, useRef } from "react";
import { cn } from "@/utils/cn";
import { fieldLabelClassName, fieldMessageClassName, fieldWrapperClassName } from "./fieldStyles";

interface StepperProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "className" | "type" | "min" | "max" | "step"
> {
  label: string;
  /** Підпис для екранних читалок, коли видимий підпис стоїть деінде (рядок таблиці). */
  hideLabel?: boolean;
  min?: number;
  max?: number;
  step?: number;
  hint?: string;
  error?: string;
  className?: string;
}

/** Записує значення так, ніби його ввели з клавіатури: React бачить звичайний `onChange`. */
function setNativeValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

/**
 * Кількість з кнопками «−» і «+» (D313): скільки боксів, скільки штук. Число можна й ввести з
 * клавіатури. Працює і у звичайній формі (`name`, `defaultValue`), і з `value` та `onChange`.
 */
export default function Stepper({
  label,
  hideLabel = false,
  min = 0,
  max,
  step = 1,
  hint,
  error,
  className,
  id: idProp,
  disabled,
  ...rest
}: StepperProps) {
  const autoId = useId();
  const id = idProp ?? autoId;
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const describedBy = [hint ? hintId : "", error ? errorId : ""].filter(Boolean).join(" ");
  const inputRef = useRef<HTMLInputElement>(null);

  const shift = (direction: 1 | -1) => {
    const input = inputRef.current;
    if (!input) return;
    const current = Number.parseInt(input.value, 10);
    // Порожнє поле: перше натискання ставить найменше значення.
    let next = Number.isFinite(current) ? current + direction * step : min;
    if (next < min) next = min;
    if (max !== undefined && next > max) next = max;
    setNativeValue(input, String(next));
  };

  const buttonClassName =
    "relative grid h-full w-10.5 shrink-0 place-items-center rounded-full text-lead font-semibold text-grey-text transition hover:text-blue active:scale-[92%] disabled:pointer-events-none disabled:opacity-45";

  return (
    <div className={cn(fieldWrapperClassName, className)}>
      <label htmlFor={id} className={cn(fieldLabelClassName, hideLabel && "sr-only")}>
        {label}
      </label>
      <div
        className={cn(
          "inline-flex h-11 w-fit items-center rounded-full border bg-white transition focus-within:border-blue focus-within:shadow-focus",
          error ? "border-red-border" : "border-grey-field",
        )}
      >
        <button
          type="button"
          className={buttonClassName}
          aria-label="Менше"
          disabled={disabled}
          onClick={() => shift(-1)}
        >
          −
        </button>
        <input
          ref={inputRef}
          id={id}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          className="w-16 bg-transparent text-center text-field font-bold text-navy tabular-nums outline-none"
          {...rest}
        />
        <button
          type="button"
          className={buttonClassName}
          aria-label="Більше"
          disabled={disabled}
          onClick={() => shift(1)}
        >
          +
        </button>
      </div>
      {hint ? (
        <p id={hintId} className={fieldMessageClassName(false)}>
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className={fieldMessageClassName(true)}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
