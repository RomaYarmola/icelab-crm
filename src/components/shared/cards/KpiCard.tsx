import { ReactNode } from "react";
import { cn } from "@/utils/cn";

/** Сітка плиток із формами всередині (прайс): плитки не тягнуться по висоті за сусідньою. */
export const priceTileGridClassName =
  "grid items-start gap-2.5 sm:grid-cols-2 lg:gap-3 xl:grid-cols-[repeat(auto-fill,minmax(16rem,1fr))]";

interface KpiCardProps {
  label: string;
  /** Значок у кружечку перед підписом, як в аналітиці прототипу. */
  icon?: ReactNode;
  value: ReactNode;
  /** Одиниця поруч із числом дрібніше: «кг», «₴». */
  unit?: string;
  /** Пояснення під числом. */
  sub?: ReactNode;
  /** Головна картка ряду: темний градієнт і більше число. */
  accent?: boolean;
  /** `danger`: число червоним (недостача, як «Різниця» на «Готівці», D327). */
  tone?: "default" | "danger";
  className?: string;
  /** Дії картки (кнопки, що відкривають вікна): рядком під поясненням (D320). */
  children?: ReactNode;
}

/**
 * Картка з головним числом (D311): підпис, число, пояснення. `accent` для головного показника ряду
 * (на телефоні займає весь рядок). Кладіть кілька в `KpiGrid`.
 */
export default function KpiCard({
  label,
  icon,
  value,
  unit,
  sub,
  accent = false,
  tone = "default",
  className,
  children,
}: KpiCardProps) {
  return (
    <div
      className={cn(
        "relative isolate flex min-w-0 flex-col gap-1.5 overflow-hidden rounded-card px-4.5 py-4",
        accent
          ? "col-span-full bg-gradient-card text-white shadow-kpi sm:col-span-1"
          : "border border-grey-border bg-white text-navy",
        className,
      )}
    >
      {accent ? (
        <span
          aria-hidden="true"
          className="absolute -top-45 -right-35 -z-10 size-90 rounded-full bg-glow-card"
        />
      ) : null}
      <p
        className={cn(
          "flex min-w-0 items-center gap-2.5 text-small font-medium",
          accent ? "text-ice/80" : "text-grey-text",
        )}
      >
        {icon ? (
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-blue-soft text-blue *:size-4.5">
            {icon}
          </span>
        ) : null}
        <span className="truncate">{label}</span>
      </p>
      <p
        className={cn(
          "whitespace-nowrap tabular-nums",
          accent ? "text-kpi-main" : "text-kpi",
          tone === "danger" && !accent && "text-red-error",
        )}
      >
        {value}
        {unit ? (
          <small
            className={cn(
              "ml-1.25 text-unit font-semibold tracking-normal",
              accent ? "text-ice/80" : "text-grey-text",
            )}
          >
            {unit}
          </small>
        ) : null}
      </p>
      {sub ? (
        <p className={cn("text-small", accent ? "text-ice/80" : "text-grey-muted")}>{sub}</p>
      ) : null}
      {children ? <div className="flex flex-wrap gap-2 pt-1.5">{children}</div> : null}
    </div>
  );
}
