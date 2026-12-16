import { ReactNode } from "react";
import FilterIcon from "../icons/FilterIcon";
import ModalButton from "../modal/ModalButton";

interface FiltersButtonProps {
  /** Скільки фільтрів увімкнено: число в підписі кнопки. */
  activeCount: number;
  /** Поля фільтрів; кожне застосовується одразу після вибору. */
  children: ReactNode;
  className?: string;
}

/**
 * «Фільтри» списку у вікні (D320), як у прототипі: кнопка з кількістю ввімкнених фільтрів, поля
 * одне під одним. Вибір застосовується одразу, список позаду оновлюється, вікно закриває людина.
 */
export default function FiltersButton({ activeCount, children, className }: FiltersButtonProps) {
  return (
    <ModalButton
      label={activeCount > 0 ? `Фільтри · ${activeCount}` : "Фільтри"}
      title="Фільтри"
      buttonVariant={activeCount > 0 ? "accent" : "outline"}
      icon={<FilterIcon className="size-5" />}
      className={className ?? "self-start"}
    >
      <div className="flex flex-col gap-4">{children}</div>
    </ModalButton>
  );
}
