import { ReactNode } from "react";
import { cn } from "@/utils/cn";
import InfoIcon from "../icons/InfoIcon";
import TickIcon from "../icons/TickIcon";
import WarningIcon from "../icons/WarningIcon";

export type NotificationVariant = "info" | "success" | "warning" | "error";

interface NotificationProps {
  children: ReactNode;
  variant?: NotificationVariant;
  title?: string;
  /** Кнопка або посилання справа (наприклад, «Повторити»). */
  action?: ReactNode;
  /** Свій значок замість типового для варіанта: замок у «Журнал лише для читання» (D351). */
  icon?: ReactNode;
  /**
   * `false`: звичайна плашка без озвучування (коментар у картці цеху, D325). Інакше помилки й
   * попередження озвучуються одразу.
   */
  live?: boolean;
  className?: string;
}

/** Тло й колір тексту. Пояснення (info) темне на м'якому синьому, решта кольорова (як у дизайні). */
const variants: Record<NotificationVariant, string> = {
  info: "bg-blue-soft text-grey-text",
  success: "bg-green-soft text-status-packed-text",
  warning: "bg-amber-soft text-status-in-production-text",
  error: "bg-red-soft text-red-error",
};

/** Колір значка в білому кружечку. */
const iconColors: Record<NotificationVariant, string> = {
  info: "text-blue",
  success: "text-status-packed-text",
  warning: "text-status-in-production-text",
  error: "text-red-error",
};

const icons: Record<NotificationVariant, typeof InfoIcon> = {
  info: InfoIcon,
  success: TickIcon,
  warning: WarningIcon,
  error: WarningIcon,
};

/**
 * Повідомлення в тексті сторінки (не спливає і не закриває екран). Одна плашка-пояснення на всю
 * CRM (callout з дизайну): значок у білому кружечку, заголовок, текст. Помилки й попередження
 * озвучуються як alert, решта як status.
 */
export default function Notification({
  children,
  variant = "info",
  title,
  action,
  icon,
  live = true,
  className = "",
}: NotificationProps) {
  const Icon = icons[variant];
  const role = variant === "error" || variant === "warning" ? "alert" : "status";

  return (
    <div
      role={live ? role : undefined}
      className={cn(
        "flex w-full items-center gap-3 rounded-card px-4 py-3.5 text-body leading-snug",
        variants[variant],
        className,
      )}
    >
      <span
        className={cn(
          "grid size-10 shrink-0 place-items-center self-start rounded-full bg-white",
          iconColors[variant],
        )}
      >
        {icon ?? <Icon className="size-5" />}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {title ? <p className="text-h3 text-navy">{title}</p> : null}
        {/* <div>, а не <p>: усередину передають списки й форми, а в абзаці вони ламають гідратацію. */}
        <div>{children}</div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
