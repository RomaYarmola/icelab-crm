"use client";

import type { ReactNode } from "react";
import { cn } from "@/utils/cn";
import { getCardClassName } from "./cardStyles";

interface SelectableCardProps {
  /** Чи вибрана картка: синя рамка й тінь фокуса, `aria-pressed` для читалок. */
  isSelected: boolean;
  onToggle: () => void;
  children: ReactNode;
  className?: string;
}

/**
 * Картка-перемикач (D322): уся картка це кнопка, що вмикає чи вимикає фільтр, як картки
 * «Ролі й доступ» у прототипі. Вигляд з `getCardClassName`, вибрана з тоном `selected`.
 */
export default function SelectableCard({
  isSelected,
  onToggle,
  children,
  className,
}: SelectableCardProps) {
  return (
    <button
      type="button"
      aria-pressed={isSelected}
      onClick={onToggle}
      className={getCardClassName({
        interactive: true,
        tone: isSelected ? "selected" : "default",
        className: cn("flex w-full flex-col text-left", isSelected && "shadow-focus", className),
      })}
    >
      {children}
    </button>
  );
}
