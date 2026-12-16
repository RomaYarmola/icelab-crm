import { ReactNode } from "react";
import { cn } from "@/utils/cn";
import TickIcon from "../icons/TickIcon";

export interface TimelineItem {
  id: string;
  title: ReactNode;
  /** Коли й хто: «01.11, 10:20 · Діана». */
  meta?: ReactNode;
  /** Пояснення, причина зміни. */
  body?: ReactNode;
  /** done: виконаний крок (синя крапка з галочкою), now: поточний, todo: ще попереду. */
  state?: "done" | "now" | "todo";
}

/**
 * Історія або кроки процесу (D313): крапки на вертикальній лінії. Історія замовлення, журнал змін,
 * ціни клієнта, кроки ТТН. Новий запис додається просто елементом масиву.
 */
export default function Timeline({
  items,
  className,
}: {
  items: TimelineItem[];
  className?: string;
}) {
  return (
    <ol className={cn("flex flex-col", className)}>
      {items.map((item, index) => {
        const state = item.state ?? "done";
        const isLast = index === items.length - 1;
        return (
          <li key={item.id} className={cn("relative flex gap-3", !isLast && "pb-3.5")}>
            {!isLast ? (
              <span
                aria-hidden="true"
                className="absolute top-6 bottom-0 left-2.75 w-0.5 bg-grey-border"
              />
            ) : null}
            <span
              aria-hidden="true"
              className={cn(
                "grid size-6 shrink-0 place-items-center rounded-full border-2",
                state === "done" && "border-blue bg-blue text-white",
                state === "now" && "border-blue bg-white ring-4 ring-blue-tint",
                state === "todo" && "border-grey-field bg-white",
              )}
            >
              {state === "done" ? <TickIcon className="size-3.25" /> : null}
            </span>
            <div className="flex min-w-0 flex-col gap-0.5 pt-0.5">
              <p className="text-body font-semibold text-navy">{item.title}</p>
              {item.meta ? <p className="text-small text-grey-muted">{item.meta}</p> : null}
              {item.body ? (
                <div className="text-body break-words whitespace-pre-line text-grey-text">
                  {item.body}
                </div>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
