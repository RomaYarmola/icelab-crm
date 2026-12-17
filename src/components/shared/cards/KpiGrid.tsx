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
}: {
  children: ReactNode;
  /** Підпис ряду для екранних читалок. */
  label?: string;
  className?: string;
}) {
  return (
    <div
      role={label ? "group" : undefined}
      aria-label={label}
      className={cn(
        "grid grid-cols-2 gap-2.5 sm:auto-cols-fr sm:grid-flow-col sm:grid-cols-none lg:gap-3",
        // На телефоні непарна остання картка займає весь рядок, а не стоїть сиротою (D344).
        "max-sm:[&:has(>[data-accent]:first-child)>:last-child:nth-child(even)]:col-span-full",
        "max-sm:[&:not(:has(>[data-accent]:first-child))>:last-child:nth-child(odd)]:col-span-full",
        className,
      )}
    >
      {children}
    </div>
  );
}
