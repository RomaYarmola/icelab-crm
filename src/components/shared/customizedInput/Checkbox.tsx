import { InputHTMLAttributes, useId } from "react";
import { cn } from "@/utils/cn";
import CheckboxMark from "./CheckboxMark";

interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "type"> {
  name: string;
  label: string;
  hint?: string;
  className?: string;
}

/**
 * Прапорець з підписом. Зона натискання від 44 px: клікабельний увесь рядок (підпис теж), а сам
 * квадрат `CheckboxMark` 24 px, вибраний синій з білою галочкою (як у дизайні).
 * Відправляється зі значенням «on».
 */
export default function Checkbox({ name, label, hint, className, ...rest }: CheckboxProps) {
  const id = useId();
  const hintId = `${id}-hint`;

  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <label htmlFor={id} className="flex min-h-11 items-center gap-3 text-body text-navy">
        <CheckboxMark id={id} name={name} aria-describedby={hint ? hintId : undefined} {...rest} />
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
