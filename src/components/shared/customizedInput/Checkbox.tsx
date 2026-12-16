import { InputHTMLAttributes, useId } from "react";
import { cn } from "@/utils/cn";
import TickIcon from "../icons/TickIcon";

interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "type"> {
  name: string;
  label: string;
  hint?: string;
  className?: string;
}

/**
 * Прапорець з підписом. Зона натискання від 44 px: клікабельний увесь рядок (підпис теж), а сам
 * квадрат 24 px з закругленими кутами, вибраний синій з білою галочкою (як у дизайні).
 * Відправляється зі значенням «on».
 */
export default function Checkbox({ name, label, hint, className, ...rest }: CheckboxProps) {
  const id = useId();
  const hintId = `${id}-hint`;

  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <label htmlFor={id} className="flex min-h-11 items-center gap-3 text-body text-navy">
        <span className="relative grid size-6 shrink-0 place-items-center">
          <input
            id={id}
            type="checkbox"
            name={name}
            aria-describedby={hint ? hintId : undefined}
            className="peer size-6 appearance-none rounded-lg border-2 border-grey-field bg-white transition checked:border-blue checked:bg-blue hover:border-blue disabled:border-grey-border disabled:bg-grey-light"
            {...rest}
          />
          <TickIcon className="pointer-events-none absolute size-4 text-white opacity-0 transition peer-checked:opacity-100" />
        </span>
        <span>{label}</span>
      </label>
      {hint ? (
        <p id={hintId} className="pl-9 text-small text-grey-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
