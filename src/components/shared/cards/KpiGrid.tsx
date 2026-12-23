import { ReactNode } from "react";
import { cn } from "@/utils/cn";

/**
 * Ряд KPI-карток: на телефоні по дві в рядку (головна на весь рядок), від sm у ряд. Головна
 * картка ширша за решту.
 */
export default function KpiGrid({
  children,
  label,
  className,
  isCompact = false,
}: {
  children: ReactNode;
  /** Підпис ряду для екранних читалок. */
  label?: string;
  className?: string;
  /** Невисокі плитки (`KpiCard isCompact`): скільки вміщається в ряд, остання займає решту. */
  isCompact?: boolean;
}) {
  return (
    <div
      role={label ? "group" : undefined}
      aria-label={label}
      className={cn(
        isCompact
          ? "flex flex-wrap gap-2.5 *:flex-1 *:basis-36 lg:*:basis-44"
          : "grid grid-cols-2 gap-2.5 sm:auto-cols-fr sm:grid-flow-col sm:grid-cols-none lg:gap-3",
        // На телефоні непарна остання картка займає весь рядок, а не стоїть сиротою (D344).
        !isCompact &&
          "max-sm:[&:has(>[data-accent]:first-child)>:last-child:nth-child(even)]:col-span-full",
        !isCompact &&
          "max-sm:[&:not(:has(>[data-accent]:first-child))>:last-child:nth-child(odd)]:col-span-full",
        className,
      )}
    >
      {children}
    </div>
  );
}
