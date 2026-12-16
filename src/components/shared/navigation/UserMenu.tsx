"use client";

import { ReactNode, useRef, useState } from "react";
import Popup from "../popup/Popup";

interface UserMenuProps {
  /** Перша літера імені для круглої мітки. */
  initial: string;
  /** Підпис кнопки для екранних читалок, наприклад «Профіль: Ірина Коваль». */
  label: string;
  /** Вміст попапа: хто увійшов і «Вийти» (збирається на сервері). */
  children: ReactNode;
}

/**
 * Кругла мітка користувача в шапці, що відкриває попап із профілем і «Вийти». Для ширшого екрана
 * (від `sm` до `lg`), де в нижній панелі вже немає пункту «Ще». Показується через клас обгортки
 * в `Header`; на комп'ютері користувач у бічній панелі.
 */
export default function UserMenu({ initial, label, children }: UserMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(true)}
        className="flex size-11 items-center justify-center rounded-full bg-gradient-avatar text-body font-bold text-white transition hover:brightness-110 active:scale-[98%]"
      >
        {initial}
      </button>
      <Popup
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        label={label}
        placement="top"
        anchorRef={triggerRef}
      >
        {children}
      </Popup>
    </>
  );
}
