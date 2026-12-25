import { cn } from "@/utils/cn";

export type ButtonVariant = "fill" | "accent" | "outline" | "ghost" | "danger";
export type IconButtonVariant = "plain" | "outline" | "soft" | "fill";
export type ButtonSize = "lg" | "md" | "sm";

interface ButtonClassNameOptions {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
}

/*
  Єдині стилі кнопок для <button> (MainButton), посилань у вигляді кнопки (ButtonLink) і круглих
  кнопок з іконкою (IconButton). Усі кнопки «таблетки» (D311). Наведення через `hover:`: у
  Tailwind 4 воно спрацьовує лише на пристроях з мишкою, на дотик не «залипає». Натиснення:
  active:scale-[98%]. Фокус бере глобальний :focus-visible з globals.css.
*/
const base =
  "relative inline-flex items-center justify-center gap-2 rounded-full text-button text-center whitespace-nowrap transition will-change-transform active:scale-[98%] disabled:pointer-events-none disabled:opacity-45 aria-disabled:pointer-events-none aria-disabled:opacity-45";

const variants: Record<ButtonVariant, string> = {
  // Головна дія екрана: градієнт бренду з тінню, при наведенні світлішає.
  fill: "border border-transparent bg-gradient-button text-white shadow-button hover:shadow-button-hover hover:brightness-110",
  // М'яка синя: другорядна дія, яку варто помітити.
  accent: "border border-transparent bg-blue-soft text-blue hover:bg-blue-tint",
  // Контурна: звичайна дія.
  outline:
    "border border-grey-field bg-white text-navy hover:border-blue hover:text-blue aria-expanded:border-blue aria-expanded:bg-grey-light aria-expanded:text-blue",
  // Без рамки: дія-посилання.
  ghost: "border border-transparent bg-transparent text-blue hover:bg-blue-soft",
  // Небезпечна дія: скасувати, видалити.
  danger: "border border-red-line bg-white text-red-error hover:bg-red-soft",
};

const sizes: Record<ButtonSize, string> = {
  // Екран виробництва й режим «на стіні»: кнопка, яку легко натиснути в рукавичках (60 px).
  lg: "min-h-15 px-6 text-lead",
  md: "min-h-11 px-4.5",
  // Компактна кнопка 36 px. Зона натискання все одно 44 px (ТЗ): невидимий `after` виходить на
  // 4 px угору й униз, не впливаючи на розкладку.
  sm: "min-h-9 px-3.5 text-caption after:absolute after:inset-x-0 after:-inset-y-1",
};

export function getButtonClassName({
  variant = "fill",
  size = "md",
  fullWidth = false,
}: ButtonClassNameOptions = {}): string {
  return cn(base, variants[variant], sizes[size], fullWidth && "w-full");
}

/**
 * Кругла кнопка з іконкою: той самий вигляд, що й звичайна кнопка, лише квадратна. `plain`: без
 * рамки й тла (іконка в рядку, закрити вікно), `outline`: з рамкою, як у шапці, `fill`: головна дія
 * рядка градієнтом (галочка «Запаковано» на телефоні, D404).
 */
export function getIconButtonClassName({
  variant = "plain",
  size = "md",
}: { variant?: IconButtonVariant; size?: "md" | "sm" } = {}): string {
  return cn(
    "relative inline-flex shrink-0 items-center justify-center rounded-full transition active:scale-[98%] disabled:pointer-events-none disabled:opacity-45",
    size === "md" ? "size-11" : "size-9 after:absolute after:-inset-1",
    variant === "outline" &&
      "border border-grey-field bg-white text-navy hover:border-blue hover:text-blue aria-expanded:border-blue aria-expanded:text-blue",
    variant === "fill" && variants.fill,
    variant === "soft" && "bg-ice text-grey-text hover:bg-blue-tint hover:text-navy",
    variant === "plain" && "text-navy hover:bg-ice",
  );
}
