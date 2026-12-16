import { ReactNode } from "react";

interface ListToolbarProps {
  /** Поле пошуку (`SearchField`): займає все вільне місце рядка. */
  search: ReactNode;
  /** Що стоїть праворуч від пошуку: дні, «Фільтри». */
  children?: ReactNode;
  /**
   * Місце в кінці рядка для перемикача вигляду (`RowList switchSlotId`), як у прототипі (D329).
   */
  controlsId?: string;
}

/**
 * Панель над списком (D323): пошук, дні й «Фільтри» одним рядком на комп'ютері, як у прототипі.
 * На телефоні й планшеті одне під одним, пошук першим.
 */
export default function ListToolbar({ search, children, controlsId }: ListToolbarProps) {
  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
      <div className="min-w-0 lg:flex-1">{search}</div>
      {children || controlsId ? (
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-2.5">
          {children}
          {controlsId ? (
            <div id={controlsId} className="hidden items-center empty:hidden lg:flex" />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
