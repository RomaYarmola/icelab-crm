"use client";

import { ReactNode, useState } from "react";
import { cn } from "@/utils/cn";
import { getCardClassName } from "../cards/cardStyles";
import CheckboxMark from "../customizedInput/CheckboxMark";
import ChevronIcon from "../icons/ChevronIcon";

export interface TableColumn<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** Числа (вага, сума) праворуч. */
  align?: "start" | "end";
  /** Ширина колонки класом (`w-20`); без неї колонка забирає решту. */
  widthClassName?: string;
  /** Колонку можна сортувати: значення для порівняння. Рядки за абеткою, числа від більшого. */
  sortValue?: (row: T) => string | number;
}

export interface TableGroup<T> {
  key: string;
  /** Рядок групи: «Сьогодні, 16 грудня». Без назви рядка групи немає (одна група, D331). */
  title?: ReactNode;
  /** Сірим поруч із назвою: «4 замовлення» (D324). */
  note?: ReactNode;
  /** Праворуч у рядку групи: «3 замовлення · 120 кг». */
  summary?: ReactNode;
  rows: T[];
}

interface DataTableProps<T> {
  /** Назва таблиці для екранних читалок. */
  label: string;
  columns: TableColumn<T>[];
  groups: TableGroup<T>[];
  getRowKey: (row: T) => string;
  /**
   * Рядок веде на картку: клік по рядку натискає посилання з цією адресою в рядку (його ставить
   * одна з колонок), з клавіатури працює саме посилання.
   */
  getRowHref?: (row: T) => string;
  /** Режим вибору: перша колонка з прапорцями, клік по рядку ставить чи знімає позначку. */
  selection?: {
    isChecked: (row: T) => boolean;
    isDisabled: (row: T) => boolean;
    onToggle: (row: T) => void;
    /** Підпис прапорця для читалок: «Обрати замовлення № 12». */
    label: (row: T) => string;
  };
  /** Заголовок у картці над таблицею: назва й підпис (D331). */
  heading?: ReactNode;
  /** Виділений рядок: зелена смуга ліворуч і світле тло (поточний місяць, D331). */
  isRowHighlighted?: (row: T) => boolean;
  /** Підсумковий рядок унизу жирним: значення за ключами колонок («Разом», D331). */
  totals?: Partial<Record<string, ReactNode>>;
}

/**
 * Таблиця списку (D317), як у прототипі: біла картка, заголовки дрібні сірі, рядки 64 px, групи
 * (дні) на тлі `ice`. Колонки з `sortValue` сортуються кліком по заголовку (повторний клік
 * повертає звичайний порядок), сортування всередині кожної групи. Для комп'ютера; на телефоні
 * сторінка показує картки.
 */
export default function DataTable<T>({
  label,
  columns,
  groups,
  getRowKey,
  getRowHref,
  selection,
  heading,
  isRowHighlighted,
  totals,
}: DataTableProps<T>) {
  const [sortKey, setSortKey] = useState<string | null>(null);
  const sortColumn = columns.find((column) => column.key === sortKey);
  const columnCount = columns.length + (selection ? 1 : 0);

  const sorted = (rows: T[]) => {
    const value = sortColumn?.sortValue;
    if (!value) return rows;
    return [...rows].sort((a, b) => {
      const left = value(a);
      const right = value(b);
      return typeof left === "number" && typeof right === "number"
        ? right - left
        : String(left).localeCompare(String(right), "uk");
    });
  };

  const cellClassName = (column: TableColumn<T>) =>
    cn(
      "px-3 first:pl-5 last:pr-5",
      column.align === "end" ? "text-right" : "text-left",
      column.widthClassName,
    );

  return (
    <div className={getCardClassName({ className: "overflow-x-auto p-0" })}>
      {heading ? <div className="px-5 pt-4.5 pb-2">{heading}</div> : null}
      {/* Не вужча за 600 px: на телефоні таблиця гортається вбік, а не обрізає слова (D340). */}
      <table aria-label={label} className="w-full min-w-150 table-fixed border-collapse">
        <thead>
          <tr className="border-b border-grey-border">
            {selection ? (
              <th scope="col" className="w-14 pl-5">
                <span className="sr-only">Обрати</span>
              </th>
            ) : null}
            {columns.map((column) => {
              const isSorted = sortKey === column.key;
              return (
                <th
                  key={column.key}
                  scope="col"
                  aria-sort={isSorted ? "descending" : undefined}
                  className={cn(
                    cellClassName(column),
                    "h-11 text-small font-medium whitespace-nowrap text-grey-muted",
                  )}
                >
                  {column.sortValue ? (
                    <button
                      type="button"
                      onClick={() => setSortKey(isSorted ? null : column.key)}
                      className={cn(
                        "inline-flex min-h-11 items-center gap-1 transition hover:text-navy",
                        isSorted && "text-navy",
                      )}
                    >
                      {column.header}
                      <ChevronIcon
                        className={cn("size-3.5 transition", !isSorted && "opacity-0")}
                      />
                    </button>
                  ) : (
                    column.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        {groups.map((group) => (
          <tbody key={group.key}>
            {group.title === undefined ? null : (
              <tr className="border-b border-grey-border bg-ice">
                <th
                  scope="colgroup"
                  colSpan={columnCount}
                  className="h-11 px-5 text-left text-body font-normal"
                >
                  <span className="flex items-baseline gap-2.5">
                    <span className="font-bold text-navy">{group.title}</span>
                    {group.note ? (
                      <span className="text-small text-grey-muted">{group.note}</span>
                    ) : null}
                    {group.summary ? (
                      <span className="ml-auto font-bold text-navy tabular-nums">
                        {group.summary}
                      </span>
                    ) : null}
                  </span>
                </th>
              </tr>
            )}
            {sorted(group.rows).map((row) => {
              const href = getRowHref?.(row);
              const isDisabled = selection?.isDisabled(row) ?? false;
              return (
                <tr
                  key={getRowKey(row)}
                  onClick={(event) => {
                    // Клік по посиланню чи прапорцю обробляють вони самі.
                    if ((event.target as HTMLElement).closest("a, input")) return;
                    if (selection) {
                      if (!isDisabled) selection.onToggle(row);
                    } else if (href) {
                      // Відкриваємо через посилання в рядку: та сама навігація Next.js.
                      event.currentTarget
                        .querySelector<HTMLAnchorElement>(`a[href="${href}"]`)
                        ?.click();
                    }
                  }}
                  className={cn(
                    "border-b border-grey-border transition last:border-b-0",
                    (href || selection) && !isDisabled && "cursor-pointer hover:bg-ice",
                    selection?.isChecked(row) && "bg-blue-soft hover:bg-blue-soft",
                    isRowHighlighted?.(row) &&
                      "bg-green-soft shadow-[inset_4px_0_0_var(--color-green)]",
                    isDisabled && "opacity-60",
                  )}
                >
                  {selection ? (
                    <td className="pl-5">
                      <CheckboxMark
                        checked={selection.isChecked(row)}
                        disabled={isDisabled}
                        onChange={() => selection.onToggle(row)}
                        aria-label={selection.label(row)}
                      />
                    </td>
                  ) : null}
                  {columns.map((column) => (
                    <td
                      key={column.key}
                      className={cn(cellClassName(column), "h-16 truncate text-body text-navy")}
                    >
                      {column.cell(row)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        ))}
        {totals ? (
          <tfoot>
            <tr className="border-t border-grey-border">
              {selection ? <td /> : null}
              {columns.map((column) => (
                <td
                  key={column.key}
                  className={cn(cellClassName(column), "h-14 text-body font-bold text-navy")}
                >
                  {totals[column.key] ?? null}
                </td>
              ))}
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  );
}
