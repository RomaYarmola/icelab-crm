"use client";

import { ReactNode, useEffect, useId, useRef } from "react";
import { cn } from "@/utils/cn";
import { getIconButtonClassName } from "../buttons/buttonStyles";
import CloseIcon from "../icons/CloseIcon";

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  /** Дрібніше біля заголовка: номер, дата, клієнт. */
  subtitle?: ReactNode;
  children: ReactNode;
  /** Кнопки дій унизу вікна; на телефоні вони ділять ширину порівну. */
  footer?: ReactNode;
  /** `wide` для таблиць і форм з кількома колонками. */
  size?: "md" | "wide";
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
  subtitle,
  children,
  footer,
  size = "md",
  className,
}: ModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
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
      // Native-подія close приходить і після Esc, тож стан батька завжди збігається з вікном.
      onClose={onClose}
      // Клік по самому dialog (а не по вмісту) це клік по затемненню.
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
      className={cn(
        "fixed inset-x-0 top-auto bottom-0 m-0 flex max-h-[92svh] w-full max-w-none flex-col overflow-hidden rounded-t-sheet bg-white p-0 text-navy shadow-sheet not-open:hidden",
        "animate-sheet-in backdrop:animate-fade-in backdrop:bg-navy/42 backdrop:backdrop-blur-xs",
        "md:inset-0 md:m-auto md:h-fit md:max-h-[88svh] md:animate-modal-in md:rounded-sheet",
        size === "wide"
          ? "md:w-[min(47.5rem,calc(100vw-3rem))]"
          : "md:w-[min(35rem,calc(100vw-3rem))]",
        className,
      )}
    >
      {/* «Ручка» нижнього вікна: підказує, що це шар поверх сторінки. */}
      <span
        aria-hidden="true"
        className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-grey-field md:hidden"
      />
      <header className="flex shrink-0 items-center gap-3 border-b border-grey-border px-5 pt-4.5 pb-3.5">
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 id={titleId} className="truncate text-h2 text-navy">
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
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4.5">
        {children}
      </div>
      {footer ? (
        <footer className="flex shrink-0 flex-wrap gap-2.5 border-t border-grey-border px-5 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] *:flex-1 md:justify-end md:*:flex-none">
          {footer}
        </footer>
      ) : null}
    </dialog>
  );
}
