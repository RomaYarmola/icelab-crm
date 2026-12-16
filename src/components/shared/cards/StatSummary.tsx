import { ReactNode } from "react";
import { cn } from "@/utils/cn";

interface StatSummaryProps {
  /** Підсумки рядком: «Боржників 4», «Разом борг 12 400 ₴». */
  items: { label: string; value: ReactNode }[];
  /** Праворуч: перемикач порядку чи вигляду. */
  children?: ReactNode;
  className?: string;
}

/**
 * Біла панель з кількома підсумками й перемикачем (`.debt-sum` у прототипі, D321). Підсумки
 * розділені лінією; на телефоні перемикач іде під них на всю ширину.
 */
export default function StatSummary({ items, children, className }: StatSummaryProps) {
  return (
    <section
      className={cn(
        "flex flex-wrap items-center gap-x-7 gap-y-4 rounded-card border border-grey-border bg-white px-5 py-4.5",
        className,
      )}
    >
      <dl className="flex flex-1 gap-4 md:flex-none md:gap-7">
        {items.map((item, index) => (
          <div
            key={item.label}
            className={cn(
              "flex-1 md:flex-none",
              index > 0 && "border-l border-grey-border pl-4 md:pl-7",
            )}
          >
            <dt className="text-caption text-grey-muted">{item.label}</dt>
            <dd className="mt-1 text-h2 text-navy tabular-nums">{item.value}</dd>
          </div>
        ))}
      </dl>
      {children ? <div className="w-full md:ml-auto md:w-auto">{children}</div> : null}
    </section>
  );
}
