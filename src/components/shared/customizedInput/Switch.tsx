import { InputHTMLAttributes, useId } from "react";
import { cn } from "@/utils/cn";

interface SwitchProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "type"> {
  label: string;
  hint?: string;
  className?: string;
}

/**
 * Перемикач «так / ні» для налаштування чи властивості (D313): «Однакова щомісяця», «Також
 * бухгалтер», звук у цеху. Для вибору рядків зі списку лишається `Checkbox`. Під капотом звичайний
 * прапорець (`role="switch"`), тож у формі відправляється «on», як і `Checkbox`, а керувати ним
 * можна через `checked` і `onChange`. Увесь рядок натискається, висота від 44 px.
 */
export default function Switch({ label, hint, className, ...rest }: SwitchProps) {
  const id = useId();
  const hintId = `${id}-hint`;

  return (
    <label
      htmlFor={id}
      className={cn(
        "relative flex min-h-11 cursor-pointer items-center gap-3.5 py-1 text-navy",
        className,
      )}
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-body font-semibold">{label}</span>
        {hint ? (
          <span id={hintId} className="text-small text-grey-muted">
            {hint}
          </span>
        ) : null}
      </span>
      <input
        id={id}
        type="checkbox"
        role="switch"
        aria-describedby={hint ? hintId : undefined}
        className="peer sr-only"
        {...rest}
      />
      <span
        aria-hidden="true"
        className="relative h-7 w-12 shrink-0 rounded-full bg-grey-field transition peer-checked:bg-blue peer-focus-visible:shadow-focus peer-disabled:opacity-45 after:absolute after:top-0.75 after:left-0.75 after:size-5.5 after:rounded-full after:bg-white after:shadow-knob after:transition peer-checked:after:translate-x-5"
      />
    </label>
  );
}
