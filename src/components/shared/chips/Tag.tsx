import { ReactNode } from "react";
import { cn } from "@/utils/cn";

export type TagVariant =
  "outline" | "plain" | "neutral" | "blue" | "green" | "amber" | "red" | "navy" | "glass";

interface TagProps {
  children: ReactNode;
  /**
   * `outline`: контурна «таблетка»; `plain`: просто підпис без рамки (не схожий на кнопку);
   * `neutral`, `blue`, `green`, `amber`, `red`, `navy`: кольорова мітка («Нове», «Борг», роль).
   */
  variant?: TagVariant;
  className?: string;
}

const variants: Record<TagVariant, string> = {
  outline: "h-6 rounded-full border border-grey-field px-2.5 text-small text-navy",
  plain: "text-caption text-grey-text",
  neutral: "h-6 rounded-full bg-ice px-2.5 text-small text-grey-text",
  blue: "h-6 rounded-full bg-blue-tint px-2.5 text-small text-blue",
  green: "h-6 rounded-full bg-status-packed px-2.5 text-small text-status-packed-text",
  amber:
    "h-6 rounded-full bg-status-in-production px-2.5 text-small text-status-in-production-text",
  red: "h-6 rounded-full bg-status-cancelled px-2.5 text-small text-status-cancelled-text",
  navy: "h-6 rounded-full bg-navy px-2.5 text-small text-white",
  // На темній головній картці (D324): напівпрозора «таблетка», як у прототипі.
  glass: "h-6 rounded-full border border-white/25 bg-white/15 px-2.5 text-small text-white",
};

/**
 * Невелика мітка без дії: локація в шапці, місто, код, «Нове», роль. Не клікабельна, тож зона
 * натискання 44 px не потрібна. Клікабельний аналог (вибір локації) це `LocationSelect`, фільтр це
 * `Chip`.
 */
export default function Tag({ children, variant = "outline", className = "" }: TagProps) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 font-semibold whitespace-nowrap [&>svg]:size-3.5",
        variants[variant],
        className,
      )}
    >
      {children}
    </span>
  );
}
