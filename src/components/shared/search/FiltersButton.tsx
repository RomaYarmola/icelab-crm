"use client";

import { ReactNode, useContext } from "react";
import { cn } from "@/utils/cn";
import FilterIcon from "../icons/FilterIcon";
import ModalButton from "../modal/ModalButton";
import { FiltersTriggerContext } from "./toolbarContext";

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
 * Усередині `ListToolbar` на телефоні це значок у полі пошуку (D344); увімкнені фільтри фарбують
 * його синім, число йде в підпис для читалок.
 */
export default function FiltersButton({ activeCount, children, className }: FiltersButtonProps) {
  const trigger = useContext(FiltersTriggerContext);
  const label = activeCount > 0 ? `Фільтри · ${activeCount}` : "Фільтри";
  return (
    <ModalButton
      label={label}
      title="Фільтри"
      trigger={trigger}
      buttonVariant={activeCount > 0 ? "accent" : "outline"}
      icon={<FilterIcon className="size-5" />}
      className={
        trigger === "icon"
          ? cn(
              "size-9 border-transparent bg-transparent",
              activeCount > 0 ? "text-blue" : "text-grey-text",
            )
          : (className ?? "self-start")
      }
    >
      <div className="flex flex-col gap-4">{children}</div>
    </ModalButton>
  );
}
