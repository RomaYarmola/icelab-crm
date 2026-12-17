import { cn } from "@/utils/cn";

export interface StatPill {
  value: number | string;
  label: string;
  /** Щось потребує дії: червона пігулка. */
  isWarning?: boolean;
}

/**
 * Лічильники пігулками в рядок (D319), як `.ttn-sum` у прототипі: «3 відправки · 2 готові до ТТН».
 * Нульові з позначкою `isWarning` не показуємо.
 */
export default function StatPills({ items, label }: { items: StatPill[]; label: string }) {
  const shown = items.filter((item) => !(item.isWarning && Number(item.value) === 0));
  return (
    <ul aria-label={label} className="flex flex-wrap gap-1 md:gap-1.5">
      {shown.map((item) => (
        <li
          key={item.label}
          className={cn(
            "inline-flex h-7.5 items-center gap-1.5 rounded-full border border-grey-border bg-white px-3 text-caption text-grey-text",
            item.isWarning && "border-status-cancelled bg-red-soft text-status-cancelled-text",
          )}
        >
          <b className={cn("font-bold", item.isWarning ? "" : "text-navy")}>{item.value}</b>
          {item.label}
        </li>
      ))}
    </ul>
  );
}
