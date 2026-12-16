import { ReactNode } from "react";
import { cn } from "@/utils/cn";

interface KpiCardProps {
  label: string;
  value: ReactNode;
  /** Одиниця поруч із числом дрібніше: «кг», «₴». */
  unit?: string;
  /** Пояснення під числом. */
  sub?: ReactNode;
  /** Головна картка ряду: темний градієнт і більше число. */
  accent?: boolean;
  className?: string;
  children?: ReactNode;
}

/**
 * Картка з головним числом (D311): підпис, число, пояснення. `accent` для головного показника ряду
 * (на телефоні займає весь рядок). Кладіть кілька в `KpiGrid`.
 */
export default function KpiCard({
  label,
  value,
  unit,
  sub,
  accent = false,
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
        className={cn("truncate text-small font-medium", accent ? "text-ice/80" : "text-grey-text")}
      >
        {label}
      </p>
      <p className={cn("whitespace-nowrap tabular-nums", accent ? "text-kpi-main" : "text-kpi")}>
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
      {children}
    </div>
  );
}
