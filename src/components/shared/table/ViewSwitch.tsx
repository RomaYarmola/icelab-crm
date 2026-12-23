"use client";

import { useStoredValue } from "../navigation/useStoredFlag";
import SegmentedControl from "../chips/SegmentedControl";
import GridIcon from "../icons/GridIcon";
import ListIcon from "../icons/ListIcon";
import TableIcon from "../icons/TableIcon";

export type ListView = "cards" | "table" | "list";

const VIEWS: readonly ListView[] = ["cards", "table", "list"];

const VIEW_OPTIONS = {
  cards: { label: <GridIcon className="size-5" />, ariaLabel: "Картки" },
  table: { label: <TableIcon className="size-5" />, ariaLabel: "Таблиця" },
  list: { label: <ListIcon className="size-5" />, ariaLabel: "Список" },
} as const;

/**
 * Вигляд списку, збережений на пристрої окремо для кожного списку (`icelab-view-<key>`), як у
 * прототипі (D317). На телефоні завжди картки: перемикач `ViewSwitch` там прихований, а сторінка
 * показує другий вигляд лише від md.
 */
export function useListView(key: string, fallback: ListView): [ListView, (view: ListView) => void] {
  return useStoredValue(`icelab-view-${key}`, fallback, VIEWS);
}

interface ViewSwitchProps {
  /** Які вигляди є в цього списку: картки й таблиця (замовлення) чи картки й список (заявки). */
  views: readonly ListView[];
  value: ListView;
  onChange: (view: ListView) => void;
  /** Показувати й на телефоні (мобільна таблиця: замовлення D346, цех D387); інакше лише від md. */
  isPhone?: boolean;
}

/** Перемикач «картки / таблиця» зі значками (D317). Від md; на телефоні завжди картки. */
export default function ViewSwitch({ views, value, onChange, isPhone = false }: ViewSwitchProps) {
  return (
    <SegmentedControl
      label="Вигляд"
      className={isPhone ? "h-11 md:hidden" : "hidden md:inline-flex"}
      value={value}
      onChange={onChange}
      options={views.map((view) => ({ value: view, ...VIEW_OPTIONS[view] }))}
    />
  );
}
