import { ReactNode } from "react";
import { cn } from "@/utils/cn";

export interface DetailItem {
  label: string;
  /** Порожнє значення показуємо як «Не вказано». */
  value: ReactNode;
}

interface DetailListProps {
  items: DetailItem[];
  className?: string;
}

/** Перелік «назва: значення» для перегляду даних картки: дві колонки, назва дрібна й сіра, значення напівжирне. */
export default function DetailList({ items, className }: DetailListProps) {
  return (
    <dl className={cn("grid grid-cols-[minmax(7rem,40%)_1fr] gap-x-4 gap-y-2.5", className)}>
      {items.map((item) => {
        const isEmpty = item.value === null || item.value === undefined || item.value === "";
        return (
          <div key={item.label} className="contents">
            <dt className="pt-px text-caption text-grey-muted">{item.label}</dt>
            <dd className="min-w-0 text-body font-medium break-words whitespace-pre-line text-navy">
              {isEmpty ? (
                <span className="font-normal text-grey-muted">Не вказано</span>
              ) : (
                item.value
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
