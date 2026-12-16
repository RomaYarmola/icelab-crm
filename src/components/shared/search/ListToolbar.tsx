import { ReactNode } from "react";

interface ListToolbarProps {
  /** Поле пошуку (`SearchField`): займає все вільне місце рядка. */
  search: ReactNode;
  /** Що стоїть праворуч від пошуку: дні, «Фільтри». */
  children?: ReactNode;
}

/**
 * Панель над списком (D323): пошук, дні й «Фільтри» одним рядком на комп'ютері, як у прототипі.
 * На телефоні й планшеті одне під одним, пошук першим.
 */
export default function ListToolbar({ search, children }: ListToolbarProps) {
  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
      <div className="min-w-0 lg:flex-1">{search}</div>
      {children ? (
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-2.5">{children}</div>
      ) : null}
    </div>
  );
}
