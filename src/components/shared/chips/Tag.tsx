import { ReactNode } from "react";
import { cn } from "@/utils/cn";
import CloseIcon from "../icons/CloseIcon";

export type TagVariant =
  | "outline"
  | "plain"
  | "neutral"
  | "blue"
  | "green"
  | "amber"
  | "red"
  | "navy"
  | "glass"
  | "ice2"
  | "ice3"
  | "ice16"
  | "ice19"
  | "iceBlock";

interface TagProps {
  children: ReactNode;
  /**
   * `outline`: контурна «таблетка»; `plain`: просто підпис без рамки (не схожий на кнопку);
   * `neutral`, `blue`, `green`, `amber`, `red`, `navy`: кольорова мітка («Нове», «Борг», роль);
   * `ice…`: розмір льоду в цеху (D459).
   */
  variant?: TagVariant;
  /** `sm`: дрібніша, щоб кілька міток стали в один рядок картки на телефоні (D404). */
  size?: "md" | "sm";
  className?: string;
  /**
   * Хрестик «×» усередині мітки (D347), як «Нове ×» у цеху прототипу: знімає мітку з одного
   * елемента. Підпис хрестика для читалок у `dismissLabel`.
   */
  onDismiss?: () => void;
  dismissLabel?: string;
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
  ice2: "h-6 rounded-full bg-ice-2mm px-2.5 text-small text-white",
  ice3: "h-6 rounded-full bg-ice-3mm px-2.5 text-small text-white",
  ice16: "h-6 rounded-full bg-ice-16mm px-2.5 text-small text-white",
  ice19: "h-6 rounded-full bg-ice-19mm px-2.5 text-small text-white",
  iceBlock: "h-6 rounded-full bg-ice-block px-2.5 text-small text-white",
  // На темній головній картці (D324): напівпрозора «таблетка», як у прототипі.
  glass: "h-6 rounded-full border border-white/25 bg-white/15 px-2.5 text-small text-white",
};

/**
 * Невелика мітка без дії: локація в шапці, місто, код, «Нове», роль. Сама не клікабельна;
 * клікабельний аналог (вибір локації) це `LocationSelect`, фільтр це `Chip`. Єдина дія — хрестик
 * `onDismiss`, у якого зона натискання розширена до 44 px.
 */
export default function Tag({
  children,
  variant = "outline",
  size = "md",
  className = "",
  onDismiss,
  dismissLabel = "Прибрати",
}: TagProps) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 font-semibold whitespace-nowrap [&>svg]:size-3.5",
        variants[variant],
        size === "sm" && "h-5 px-1.75 text-nav",
        className,
      )}
    >
      {children}
      {onDismiss ? (
        <button
          type="button"
          aria-label={dismissLabel}
          onClick={onDismiss}
          className="relative -mr-1 grid size-4 place-items-center rounded-full opacity-70 transition after:absolute after:-inset-3.5 hover:opacity-100"
        >
          <CloseIcon className="size-3.5" />
        </button>
      ) : null}
    </span>
  );
}
