import { cn } from "@/utils/cn";

interface FieldClassNameOptions {
  /** Поле з помилкою: червона рамка й тінь. */
  hasError?: boolean;
  /** Багаторядкове поле: вища, з вертикальним відступом. */
  isMultiline?: boolean;
  className?: string;
}

/**
 * Вигляд поля форми: поле вводу, список (select), пошук і багаторядкове поле виглядають однаково.
 * Однорядкове поле це «таблетка» 44 px, багаторядкове має закруглення `rounded-field`. Шрифт
 * `text-field`: на сенсорних екранах 16 px (iOS не збільшує сторінку), від md з мишею як `text-body`.
 * Список вибору й вибір файла це не поля для тексту, вони передають `text-body` (D409). Фокус:
 * рамка змінює колір на акцентний синій і з'являється м'яке кільце `shadow-focus`, товщина рамки не змінюється. Усі значення беруться з токенів у globals.css.
 */
export function getFieldClassName({
  hasError = false,
  isMultiline = false,
  className,
}: FieldClassNameOptions = {}) {
  return cn(
    "w-full border bg-white px-4 text-field text-navy outline-none placeholder:text-grey-muted transition disabled:opacity-60",
    hasError
      ? "border-red-border focus:shadow-focus-error"
      : "border-grey-field focus:border-blue focus:shadow-focus",
    isMultiline ? "min-h-22 resize-y rounded-field py-3" : "min-h-11 rounded-full",
    className,
  );
}

/** Обгортка поля: підпис, саме поле й повідомлення під ним з однаковими відступами. */
export const fieldWrapperClassName = "flex w-full flex-col gap-1.5";

/** Підпис над полем: дрібний, напівжирний, другорядного кольору (як у дизайні). */
export const fieldLabelClassName = "text-small font-semibold text-grey-text";

/** Повідомлення під полем: помилка червона, підказка третинного кольору. */
export const fieldMessageClassName = (isError: boolean) =>
  cn("text-small", isError ? "text-red-error" : "text-grey-muted");
