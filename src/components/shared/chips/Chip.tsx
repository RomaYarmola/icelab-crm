import { ReactNode } from "react";
import { cn } from "@/utils/cn";

interface ChipProps {
  children: ReactNode;
  /** Вибраний фільтр. */
  selected?: boolean;
  onClick?: () => void;
  className?: string;
}

/**
 * Фільтр-таблетка («Сьогодні», «Вчора»), вибір одного з варіантів. 40 px, зона натискання 44 px
 * завдяки невидимому `after`. Вибрана: градієнт бренду, біла.
 */
export default function Chip({ children, selected = false, onClick, className = "" }: ChipProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        "relative inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-button transition after:absolute after:inset-x-0 after:-inset-y-0.5 active:scale-[98%]",
        selected
          ? "border-transparent bg-gradient-button text-white"
          : "border-grey-field bg-white text-grey-text hover:border-blue hover:text-navy",
        className,
      )}
    >
      {children}
    </button>
  );
}
