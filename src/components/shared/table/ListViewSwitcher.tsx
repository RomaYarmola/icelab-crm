"use client";

import { ReactNode } from "react";
import { cn } from "@/utils/cn";
import ViewSwitch, { type ListView, useListView } from "./ViewSwitch";

interface ListViewSwitcherProps {
  /** Ключ збереженого вибору на пристрої: «drafts», «orders». */
  storageKey: string;
  /** Типовий вигляд на комп'ютері, поки людина не обрала свій. */
  fallback: ListView;
  /** Вигляди списку; `cards` обов'язковий, бо на телефоні завжди картки. */
  views: { cards: ReactNode } & Partial<Record<Exclude<ListView, "cards">, ReactNode>>;
  /** Що стоїть зліва від перемикача (лічильник, примітка). */
  toolbar?: ReactNode;
}

/**
 * Список з перемикачем вигляду (D317): обрані на пристрої «картки / таблиця / список». Обидва
 * вигляди сторінка будує заздалегідь (на сервері), тут лише показуємо обраний. На телефоні
 * завжди картки, без перемикача.
 */
export default function ListViewSwitcher({
  storageKey,
  fallback,
  views,
  toolbar,
}: ListViewSwitcherProps) {
  const available = (Object.keys(views) as ListView[]).filter((view) => views[view]);
  const [view, setView] = useListView(storageKey, fallback);
  const current = available.includes(view) ? view : "cards";
  const isCards = current === "cards";

  return (
    <div className="flex flex-col gap-4">
      <div
        className={cn("items-center justify-between gap-3", toolbar ? "flex" : "hidden md:flex")}
      >
        <div className="min-w-0">{toolbar}</div>
        <ViewSwitch views={available} value={current} onChange={setView} />
      </div>
      {isCards ? null : <div className="hidden md:block">{views[current]}</div>}
      <div className={cn(!isCards && "md:hidden")}>{views.cards}</div>
    </div>
  );
}
