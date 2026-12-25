"use client";

import { ReactNode, useEffect, useId, useRef } from "react";
import { cn } from "@/utils/cn";
import { getIconButtonClassName } from "../buttons/buttonStyles";
import CloseIcon from "../icons/CloseIcon";
import { useBackdropClose } from "./useBackdropClose";

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  /**
   * Заголовок лише для читалки: вміст уже має свій (сторінка у вікні за адресою, D320). Угорі
   * лишається кнопка «Закрити».
   */
  isTitleHidden?: boolean;
  /** Дрібніше біля заголовка: номер, дата, клієнт. */
  subtitle?: ReactNode;
  children: ReactNode;
  /** Кнопки дій унизу вікна; на телефоні вони ділять ширину порівну. */
  footer?: ReactNode;
  /** `wide` для таблиць і форм з кількома колонками. */
  size?: "md" | "wide";
  /**
   * `side`: від md панель на всю висоту справа (деталі замовлення, запис журналу), як `.ov.side` у
   * прототипі (D320). На телефоні однаково нижнє вікно.
   */
  variant?: "center" | "side";
  className?: string;
}

/**
 * Модальне вікно (D313). На телефоні нижнє вікно на всю ширину з «ручкою» зверху, від md вікно по
 * центру. Заголовок і кнопка «Закрити», вміст прокручується, дії внизу. Побудоване на нативному
 * `<dialog>`: фокус тримається всередині, Esc закриває, решта сторінки недоступна й затемнена,
 * клік по затемненню теж закриває.
 */
export default function Modal({
  isOpen,
  onClose,
  title,
  isTitleHidden = false,
  subtitle,
  children,
  footer,
  size = "md",
  variant = "center",
  className,
}: ModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const backdropClose = useBackdropClose(onClose);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) dialog.showModal();
    if (!isOpen && dialog.open) dialog.close();
  }, [isOpen]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      // Native-подія close приходить і після Esc, тож стан батька завжди збігається з вікном. React
      // передає close вкладеного вікна (календар у формі) і зовнішньому: реагуємо лише на своє,
      // інакше вибір дати закривав усе вікно замовлення (D352).
      onClose={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      {...backdropClose}
      className={cn(
        "fixed inset-x-0 top-auto bottom-0 m-0 flex max-h-[92svh] w-full max-w-none flex-col overflow-hidden rounded-t-sheet bg-white p-0 text-navy shadow-sheet not-open:hidden",
        "animate-sheet-in backdrop:animate-fade-in backdrop:bg-navy/42 backdrop:backdrop-blur-xs",
        variant === "side"
          ? "md:inset-y-3 md:right-3 md:left-auto md:m-0 md:h-auto md:max-h-none md:animate-panel-in md:rounded-sheet"
          : "md:inset-0 md:m-auto md:h-fit md:max-h-[88svh] md:animate-modal-in md:rounded-sheet",
        size === "wide"
          ? "md:w-[min(47.5rem,calc(100vw-3rem))]"
          : variant === "side"
            ? "md:w-[min(32.5rem,calc(100vw-1.5rem))]"
            : "md:w-[min(35rem,calc(100vw-3rem))]",
        className,
      )}
    >
      {/* «Ручка» нижнього вікна: підказує, що це шар поверх сторінки. */}
      <span
        aria-hidden="true"
        className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-grey-field md:hidden"
      />
      <header
        className={cn(
          "flex shrink-0 items-center gap-3 px-5 pt-4.5",
          isTitleHidden ? "pb-0" : "border-b border-grey-border pb-3.5",
        )}
      >
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 id={titleId} className={cn("truncate text-h2 text-navy", isTitleHidden && "sr-only")}>
            {title}
          </h2>
          {subtitle ? <div className="text-small text-grey-muted">{subtitle}</div> : null}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрити"
          className={getIconButtonClassName({ variant: "soft" })}
        >
          <CloseIcon className="size-5" />
        </button>
      </header>
      {/* `flex-auto`, а не `flex-1`: висота вікна не задана, і Safari на iPhone рахував основу 0 і
          стискав вміст до нуля, лишаючи від нижнього вікна саму шапку. `min-h-0` дає прокрутку.
          `relative`: приховані поля (`sr-only` у перемикачах) прокручуються разом із вмістом. Без
          нього вони розтягували саме вікно, і клік по перемикачу відкривав порожнечу (D398).
          Прокрутка лише вгору-вниз (D402): `overflow-x-clip` на вмісті не дає зсунути вікно вбік ні
          пальцем, ні фокусом, навіть якщо щось усередині ширше за нього. */}
      <div className="min-h-0 flex-auto overflow-x-hidden overflow-y-auto overscroll-contain">
        <div className="relative overflow-x-clip px-5 py-4.5 wrap-break-word">{children}</div>
      </div>
      {footer ? (
        <footer className="flex shrink-0 flex-wrap gap-2.5 border-t border-grey-border px-5 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] *:flex-1 md:justify-end md:*:flex-none">
          {footer}
        </footer>
      ) : null}
    </dialog>
  );
}
