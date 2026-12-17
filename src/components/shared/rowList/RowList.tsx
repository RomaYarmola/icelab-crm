"use client";

import { ReactNode } from "react";
import { cn } from "@/utils/cn";
import SlotPortal from "../slot/SlotPortal";
import ViewSwitch, { useListView } from "../table/ViewSwitch";

type RowListView = "list" | "cards";

interface RowListProps {
  /** Назва списку для екранних читалок. */
  label: string;
  /** Ключ збереженого вигляду на пристрої: «clients», «users». */
  storageKey: string;
  /** Типовий вигляд на комп'ютері, поки людина не обрала свій (як у прототипі). */
  fallback?: RowListView;
  /** Що стоїть ліворуч від перемикача: заголовок, лічильник, кнопка. */
  toolbar?: ReactNode;
  /** Без перемикача: коли він уже є в спільному рядку над кількома списками. */
  isSwitchHidden?: boolean;
  /**
   * Місце для перемикача вище на сторінці (рядок вкладок, як у прототипі, D326): перемикач
   * переноситься туди, а власного рядка над списком немає.
   */
  switchSlotId?: string;
  /**
   * Заголовок усередині панелі над рядками (D337): назва, підказка й кнопка в одній білій картці,
   * як «Довідники» в прототипі. На телефоні стоїть над картками на всю ширину.
   */
  heading?: ReactNode;
  /** Під рядками в тій самій білій панелі (плашка «Приховане не зникає» в довідниках, D349). */
  footer?: ReactNode;
  /** Рядки `RowItem`. */
  children: ReactNode;
}

/**
 * Список рядками в одній білій панелі або тими самими рядками картками (D318), як `.list` і
 * `.list.as-cards` у прототипі: один вміст, два вигляди. Вибір пам'ятає пристрій окремо для
 * кожного списку; на телефоні завжди картки.
 */
export default function RowList({
  label,
  storageKey,
  fallback = "list",
  toolbar,
  isSwitchHidden = false,
  switchSlotId,
  heading,
  footer,
  children,
}: RowListProps) {
  const [stored, setView] = useListView(storageKey, fallback);
  const view: RowListView = stored === "cards" ? "cards" : "list";

  const switchInSlot = switchSlotId && !isSwitchHidden && !toolbar;

  return (
    <div className="flex flex-col gap-3">
      {switchInSlot ? (
        <SlotPortal id={switchSlotId}>
          <span className="hidden md:flex">
            <ViewSwitch views={["list", "cards"]} value={view} onChange={setView} />
          </span>
        </SlotPortal>
      ) : null}
      {!switchInSlot && (toolbar || !isSwitchHidden) ? (
        <div
          className={cn("items-center justify-between gap-3", toolbar ? "flex" : "hidden md:flex")}
        >
          <div className="min-w-0">{toolbar}</div>
          {isSwitchHidden ? null : (
            <ViewSwitch views={["list", "cards"]} value={view} onChange={setView} />
          )}
        </div>
      ) : null}
      <ul aria-label={label} data-view={view} className={rowListClassName}>
        {heading ? (
          <li className="col-span-full flex flex-wrap items-center justify-between gap-3 md:group-data-[view=list]/rows:px-4.5 md:group-data-[view=list]/rows:py-4">
            {heading}
          </li>
        ) : null}
        {children}
        {footer ? (
          <li className="col-span-full md:group-data-[view=list]/rows:px-4.5 md:group-data-[view=list]/rows:py-4">
            {footer}
          </li>
        ) : null}
      </ul>
    </div>
  );
}

/**
 * Панель списку: на телефоні й у вигляді «картки» сітка карток, у вигляді «список» від md одна
 * біла картка з рядками через тонку лінію.
 */
export const rowListClassName = cn(
  "group/rows grid gap-3 md:grid-cols-2 lg:grid-cols-[repeat(auto-fill,minmax(21.25rem,1fr))]",
  "md:data-[view=list]:flex md:data-[view=list]:flex-col md:data-[view=list]:gap-0",
  "md:data-[view=list]:divide-y md:data-[view=list]:divide-grey-border",
  "md:data-[view=list]:overflow-hidden md:data-[view=list]:rounded-card",
  "md:data-[view=list]:border md:data-[view=list]:border-grey-border md:data-[view=list]:bg-white",
);
