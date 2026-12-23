import { ReactNode } from "react";
import { cn } from "@/utils/cn";
import FlakeIcon from "../icons/FlakeIcon";

/** Сітка плиток із формами всередині (прайс): плитки не тягнуться по висоті за сусідньою. */
export const priceTileGridClassName =
  "grid items-start gap-2.5 sm:grid-cols-2 lg:gap-3 xl:grid-cols-4";

interface KpiCardProps {
  label: string;
  /** Значок у кружечку перед підписом, як в аналітиці прототипу. */
  icon?: ReactNode;
  value: ReactNode;
  /** Одиниця поруч із числом дрібніше: «кг», «₴». */
  unit?: string;
  /** Пояснення під числом. */
  sub?: ReactNode;
  /** Головна картка ряду: темний градієнт, більше число й значок у куті. */
  accent?: boolean;
  /** Значок у правому верхньому куті головної картки (D344): за замовчуванням сніжинка. */
  mark?: ReactNode;
  /**
   * Другорядна картка (`.k3` у прототипі): видно лише на широкому екрані від 1440 px, щоб на
   * телефоні дві картки стояли в ряд без сироти, а на комп'ютері ряд не стискався.
   */
  isOptional?: boolean;
  /** `danger`: число червоним (недостача, як «Різниця» на «Готівці», D327). */
  tone?: "default" | "danger";
  /**
   * Розкладка дій під числом. `price`: як у плитках прайсу прототипу (D351) — головна кнопка
   * розтягується на всю ширину, «Історія» праворуч поруч, а у вузькій плитці під нею.
   */
  actionsLayout?: "wrap" | "price";
  /** Невисока плитка (D387): число й пояснення в одному рядку, без значка в куті. */
  isCompact?: boolean;
  className?: string;
  /** Дії картки (кнопки, що відкривають вікна): рядком під поясненням (D320). */
  children?: ReactNode;
}

/**
 * Картка з головним числом (D311): підпис, число, пояснення. `accent` для головного показника ряду
 * (на телефоні займає весь рядок, сніжинка в куті, D344). Пояснення під числом в один рядок, як у
 * прототипі. Кладіть кілька в `KpiGrid`.
 */
export default function KpiCard({
  label,
  icon,
  value,
  unit,
  sub,
  accent = false,
  mark,
  isOptional = false,
  tone = "default",
  actionsLayout = "wrap",
  isCompact = false,
  className,
  children,
}: KpiCardProps) {
  return (
    <div
      data-accent={accent || undefined}
      className={cn(
        "relative isolate flex min-w-0 overflow-hidden rounded-card",
        isCompact ? "flex-wrap items-baseline gap-x-2.5 px-4 py-2" : "flex-col gap-1.5 px-4.5 py-4",
        isOptional && "max-wide:hidden",
        accent
          ? cn(
              "bg-gradient-card text-white shadow-kpi",
              !isCompact && "col-span-full sm:col-span-1",
            )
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
      {accent && !isCompact ? (
        <span aria-hidden="true" className="absolute top-4 right-4 text-ice/60 *:size-5.5">
          {mark ?? <FlakeIcon />}
        </span>
      ) : null}
      <p
        className={cn(
          "flex min-w-0 items-center gap-2.5 text-small font-medium",
          accent ? "text-ice/80" : "text-grey-text",
          accent && !isCompact && "pr-8",
          isCompact && "basis-full text-caption",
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
          isCompact ? "text-h2" : accent ? "text-kpi-main" : "text-kpi",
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
        <p
          className={cn(
            "text-small",
            accent ? "text-ice/80" : "truncate text-grey-muted",
            isCompact && "text-caption",
          )}
        >
          {sub}
        </p>
      ) : null}
      {children ? (
        <div
          className={
            actionsLayout === "price"
              ? "flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-2"
              : "flex flex-wrap gap-2 pt-1.5"
          }
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}
