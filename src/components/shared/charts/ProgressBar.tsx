import { cn } from "@/utils/cn";

/**
 * Смужка частки (D319), як `.prog` у прототипі: 8 px, градієнт кнопки на світлому тлі. Значення
 * дублюйте текстом поруч: смужка для ока, читалки її пропускають. `onDark`: на темній головній
 * картці (D325), напівпрозора доріжка й біла заливка.
 */
export default function ProgressBar({
  value,
  max,
  tone = "light",
}: {
  value: number;
  max: number;
  tone?: "light" | "onDark";
}) {
  const percent = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <span
      aria-hidden="true"
      className={cn(
        "block h-2 overflow-hidden rounded-full",
        tone === "onDark" ? "bg-white/20" : "bg-grey-light",
      )}
    >
      <span
        className={cn(
          "block h-full rounded-full",
          tone === "onDark" ? "bg-white/85" : "bg-gradient-button",
        )}
        style={{ width: `${percent}%` }}
      />
    </span>
  );
}
