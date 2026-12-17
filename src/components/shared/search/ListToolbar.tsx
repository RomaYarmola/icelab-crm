import { ReactNode } from "react";
import { cn } from "@/utils/cn";
import { FiltersAsIcon, SearchWithInset } from "./toolbarContext";

interface ListToolbarProps {
  /** Поле пошуку (`SearchField`): займає все вільне місце рядка. */
  search: ReactNode;
  /**
   * «Фільтри» (`FiltersButton`): на телефоні значок усередині поля пошуку, ширше кнопкою з
   * підписом у рядку (D344), як у прототипі.
   */
  filters?: ReactNode;
  /** Що стоїть праворуч від пошуку: дні, списки, ролі. На телефоні рядком під пошуком. */
  children?: ReactNode;
  /**
   * Місце в кінці рядка для перемикача вигляду (`RowList switchSlotId`), як у прототипі (D329).
   */
  controlsId?: string;
  /**
   * Пошук окремим рядком до 1536 px: праворуч багато полів (журнал, D344), і в один рядок з
   * пошуком вони не вміщаються без обрізаних підписів.
   */
  isSearchOwnRow?: boolean;
  /**
   * Місце праворуч від пошуку лише на телефоні (D346): перемикач вигляду замовлень, як у прототипі.
   * Сторінка кладе туди вміст через `SlotPortal` з цим id.
   */
  phoneAsideId?: string;
}

/**
 * Панель над списком (D323, D344), як `.tools` у прототипі: від планшета пошук, дні чи списки,
 * «Фільтри» й перемикач вигляду одним рядком (переноситься, якщо не вміщається). На телефоні пошук
 * зі значком фільтрів усередині, під ним решта на всю ширину.
 */
export default function ListToolbar({
  search,
  filters,
  children,
  controlsId,
  isSearchOwnRow = false,
  phoneAsideId,
}: ListToolbarProps) {
  return (
    <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center md:gap-2.5">
      <div className="flex items-center gap-2 md:contents">
        <div
          className={cn(
            "relative min-w-0 flex-1 md:basis-44",
            isSearchOwnRow && "md:max-2xl:basis-full",
          )}
        >
          {filters ? <SearchWithInset>{search}</SearchWithInset> : search}
          {filters ? (
            <div className="absolute top-1/2 right-1 flex -translate-y-1/2 md:hidden">
              <FiltersAsIcon>{filters}</FiltersAsIcon>
            </div>
          ) : null}
        </div>
        {phoneAsideId ? (
          <div id={phoneAsideId} className="flex shrink-0 empty:hidden md:hidden" />
        ) : null}
      </div>
      {children}
      {filters ? <div className="flex max-md:hidden">{filters}</div> : null}
      {controlsId ? (
        <div id={controlsId} className="hidden items-center empty:hidden md:flex" />
      ) : null}
    </div>
  );
}
