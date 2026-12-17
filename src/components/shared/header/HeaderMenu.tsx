"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import IconButton from "../buttons/IconButton";
import MoreIcon from "../icons/MoreIcon";
import Modal from "../modal/Modal";
import { PAGE_MENU_ID } from "./PageMenu";

/**
 * Кнопка «⋯» у шапці на телефоні (D340), як у прототипі: там, де на комп'ютері значки «?» і
 * «Завантажити», на телефоні одна кнопка, щоб назва розділу вміщалась. Дії кладуть сторінки через
 * `PageMenu`; без них кнопки немає. Вікно завжди в розмітці, щоб дії мали куди потрапити.
 */
export default function HeaderMenu() {
  const [isOpen, setIsOpen] = useState(false);
  const pathname = usePathname();
  const [openedAt, setOpenedAt] = useState(pathname);
  if (openedAt !== pathname) {
    setOpenedAt(pathname);
    if (isOpen) setIsOpen(false);
  }
  return (
    <div className="order-last md:hidden [&:has(#page-menu:empty)]:hidden">
      <IconButton label="Ще дії" variant="outline" onClick={() => setIsOpen(true)}>
        <MoreIcon className="size-5" />
      </IconButton>
      <Modal isOpen={isOpen} onClose={() => setIsOpen(false)} title="Ще дії">
        <div
          id={PAGE_MENU_ID}
          className="flex flex-col gap-2"
          // Дія, що міняє сам екран («Обрати замовлення»), закриває вікно: позначена
          // `data-closes-menu`. Слухаємо подію DOM: дії потрапляють сюди порталом з інших місць.
          ref={(node) => {
            if (!node) return;
            const onClick = (event: MouseEvent) => {
              if ((event.target as Element).closest("[data-closes-menu]")) setIsOpen(false);
            };
            node.addEventListener("click", onClick);
            return () => node.removeEventListener("click", onClick);
          }}
        />
      </Modal>
    </div>
  );
}
