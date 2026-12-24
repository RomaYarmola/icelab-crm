"use client";

import { ReactNode, RefObject, useEffect, useRef } from "react";
import { cn } from "@/utils/cn";
import { useBackdropClose } from "../modal/useBackdropClose";

interface PopupProps {
  isOpen: boolean;
  onClose: () => void;
  /** Назва вікна для екранних читалок (видимого заголовка немає). */
  label: string;
  children: ReactNode;
  /**
   * `bottom`: правий нижній край над нижньою панеллю (меню «Ще» на телефоні). `top`: правий верхній
   * край під шапкою (меню користувача на ширшому екрані).
   */
  placement?: "bottom" | "top";
  /**
   * Кнопка, що відкриває попап. Якщо передано, попап при відкритті стає прямо під нею (на
   * `ANCHOR_GAP` нижче, правий край до правого краю кнопки), а не на типовому місці `placement`.
   */
  anchorRef?: RefObject<HTMLElement | null>;
  /**
   * Разом з `anchorRef`: попап такої ж ширини, як кнопка, і лівим краєм до її лівого краю (список
   * вибору в полі форми). Якщо знизу не вистачає місця, відкривається над кнопкою.
   */
  matchAnchorWidth?: boolean;
  className?: string;
}

/** Відступ між кнопкою і попапом під нею, px. */
const ANCHOR_GAP = 8;

/** Найменший відступ попапа від країв екрана, px. */
const VIEWPORT_MARGIN = 12;

const PLACEMENT_CLASS_NAMES = {
  bottom:
    "animate-popup-in top-auto right-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] left-auto",
  // Правий відступ збігається з відступом шапки (px-4, md:px-6, xl:px-8).
  top: "animate-popup-in-top top-[calc(4.5rem+env(safe-area-inset-top))] right-4 bottom-auto left-auto md:right-6 xl:right-8",
} as const;

/**
 * Компактний попап, прикріплений до правого краю: знизу над нижньою панеллю телефона (меню «Ще»)
 * або зверху під шапкою (меню користувача, вибір локації). Не на всю ширину: типово 15 rem = 240 px, як меню в дизайні; «Ще» і мітка користувача задають свою через `className`. Побудований на нативному
 * `<dialog>`: фокус тримається всередині, Esc закриває, решта сторінки недоступна. Закривається
 * також кліком поза вікном. Фон за меню не затемнюється (як у дизайні). Поява йде тим самим ефектом плавності, що й решта інтерфейсу
 * (`--transition-duration`).
 */
export default function Popup({
  isOpen,
  onClose,
  label,
  children,
  placement = "bottom",
  anchorRef,
  matchAnchorWidth = false,
  className,
}: PopupProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const backdropClose = useBackdropClose(onClose);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) {
      // Положення рахуємо в момент відкриття за справжнім місцем кнопки, тож воно не залежить від
      // висоти шапки чи розміру екрана. Інлайн-стиль сильніший за клас `placement`.
      const anchor = anchorRef?.current?.getBoundingClientRect();
      if (anchor && matchAnchorWidth) {
        dialog.style.left = `${anchor.left}px`;
        dialog.style.width = `${anchor.width}px`;
        dialog.style.right = "auto";
        const below = window.innerHeight - anchor.bottom - ANCHOR_GAP;
        // Під кнопкою менше за 15 rem (240 px) і зверху місця більше: відкриваємо над нею.
        if (below < 240 && anchor.top > below) {
          dialog.style.top = "auto";
          dialog.style.bottom = `${window.innerHeight - anchor.top + ANCHOR_GAP}px`;
          dialog.style.maxHeight = `${anchor.top - ANCHOR_GAP * 2}px`;
        } else {
          dialog.style.top = `${anchor.bottom + ANCHOR_GAP}px`;
          dialog.style.bottom = "auto";
          dialog.style.maxHeight = `${Math.max(below - ANCHOR_GAP, 120)}px`;
        }
      } else if (anchor) {
        dialog.style.top = `${anchor.bottom + ANCHOR_GAP}px`;
        // clientWidth без смуги прокрутки: саме від неї рахує `right` фіксований елемент.
        dialog.style.right = `${document.documentElement.clientWidth - anchor.right}px`;
      } else {
        for (const property of ["top", "right", "bottom", "left", "width", "max-height"]) {
          dialog.style.removeProperty(property);
        }
      }
      dialog.showModal();
      // Попап ширший за кнопку (календар біля вузького поля) не має вилазити за екран: тримаємо
      // відступ 12 px від країв, а коли знизу не вміщається, відкриваємо над кнопкою.
      if (anchor && !matchAnchorWidth) {
        const rect = dialog.getBoundingClientRect();
        const viewportWidth = document.documentElement.clientWidth;
        if (rect.left < VIEWPORT_MARGIN) {
          dialog.style.left = `${VIEWPORT_MARGIN}px`;
          dialog.style.right = "auto";
        } else if (rect.right > viewportWidth - VIEWPORT_MARGIN) {
          dialog.style.right = `${VIEWPORT_MARGIN}px`;
        }
        if (rect.bottom > window.innerHeight - VIEWPORT_MARGIN && anchor.top > rect.height) {
          dialog.style.top = `${anchor.top - ANCHOR_GAP - rect.height}px`;
        }
      }
    }
    if (!isOpen && dialog.open) dialog.close();
  }, [isOpen, anchorRef, matchAnchorWidth]);

  return (
    <dialog
      ref={dialogRef}
      aria-label={label}
      // Native-подія close приходить і після Esc, тож стан батька завжди збігається з вікном. React
      // передає close вкладеного вікна (календар у формі) і зовнішньому: реагуємо лише на своє,
      // інакше вибір дати закривав усе вікно замовлення (D352).
      onClose={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      // Відступи в обгортці, а не в dialog: клік по самому dialog це клік поза вікном.
      {...backdropClose}
      className={cn(
        "fixed m-0 max-h-[calc(100dvh-8rem)] w-[min(15rem,calc(100vw-1.5rem))] overflow-y-auto overscroll-contain rounded-field border border-grey-border bg-white p-0 text-navy shadow-menu backdrop:bg-transparent",
        matchAnchorWidth ? "animate-popup-fade" : PLACEMENT_CLASS_NAMES[placement],
        className,
      )}
    >
      <div className="p-1.5">{children}</div>
    </dialog>
  );
}
