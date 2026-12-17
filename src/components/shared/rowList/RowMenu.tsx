"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, ReactNode, useRef, useState } from "react";
import { cn } from "@/utils/cn";
import { getIconButtonClassName } from "../buttons/buttonStyles";
import MoreIcon from "../icons/MoreIcon";
import Modal from "../modal/Modal";
import { ModalCloseContext } from "../modal/modalContext";
import { popupItemClassName } from "../navigation/navItemStyles";
import Popup from "../popup/Popup";

/** Пункт меню «⋯» рядка: відкриває вікно з формою чи деталями, або веде на сторінку. */
export type RowMenuItem = {
  label: string;
  /** Значок перед підписом, як у меню прототипу. */
  icon?: ReactNode;
  /** Небезпечна дія (вимкнути, сторно): червоний підпис. */
  isDanger?: boolean;
  /** Риска над пунктом: відділяє групу дій, як `'-'` у меню прототипу. */
  hasSeparator?: boolean;
} & (
  | {
      /** Вікно, що відкривається з пункту: та сама поведінка, що й у `ModalButton`. */
      modal: {
        title: string;
        subtitle?: ReactNode;
        size?: "md" | "wide";
        /** Як у `ModalButton`: `false`, коли після відправки є що прочитати (новий пароль). */
        closeOnSuccess?: boolean;
        content: ReactNode;
      };
      href?: never;
    }
  | { href: string; modal?: never }
);

interface RowMenuProps {
  /** Підпис кнопки для екранних читалок, типово «Ще дії». */
  label?: string;
  items: RowMenuItem[];
}

/**
 * Кнопка «⋯» у рядку чи картці списку з рідкісними діями (D343), як `data-more` + `UI.menu` у
 * прототипі: випадне меню під кнопкою, пункт відкриває вікно чи сторінку. У картці кнопка стоїть у
 * правому верхньому куті без рамки (місце дає `RowItem`), у рядку списку останньою праворуч.
 */
export default function RowMenu({ label = "Ще дії", items }: RowMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Перехід на іншу сторінку закриває вікно, як у `ModalButton`.
  const pathname = usePathname();
  const [openedAt, setOpenedAt] = useState(pathname);
  if (openedAt !== pathname) {
    setOpenedAt(pathname);
    if (openIndex !== null) setOpenIndex(null);
  }

  if (items.length === 0) return null;
  const opened = openIndex === null ? null : items[openIndex];
  const modal = opened && "modal" in opened ? opened.modal : null;
  const closeModal = () => setOpenIndex(null);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(true)}
        className={cn(
          getIconButtonClassName({ variant: "outline", size: "sm" }),
          // У картці без рамки, поки не наведено чи не відкрито (як у прототипі).
          "group-data-[view=cards]/rows:border-transparent max-md:border-transparent",
          "hover:border-grey-border aria-expanded:border-grey-border",
        )}
      >
        <MoreIcon className="size-4.5" />
      </button>
      <Popup
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        label={label}
        placement="top"
        anchorRef={triggerRef}
      >
        <div role="menu" aria-label={label} className="flex flex-col gap-0.5">
          {items.map((item, index) => {
            const className = cn(popupItemClassName(), item.isDanger && "text-red-error");
            const content = (
              <>
                {item.icon ? (
                  <span
                    className={cn(
                      "shrink-0 [&>svg]:size-4.5",
                      item.isDanger ? "text-red-error" : "text-grey-text",
                    )}
                  >
                    {item.icon}
                  </span>
                ) : null}
                <span className="min-w-0 flex-1">{item.label}</span>
              </>
            );
            return (
              <Fragment key={item.label}>
                {item.hasSeparator ? (
                  <hr className="mx-2 my-1 border-grey-border" aria-hidden="true" />
                ) : null}
                {item.href ? (
                  <Link
                    role="menuitem"
                    href={item.href}
                    className={className}
                    onClick={() => setIsOpen(false)}
                  >
                    {content}
                  </Link>
                ) : (
                  <button
                    role="menuitem"
                    type="button"
                    className={className}
                    onClick={() => {
                      setIsOpen(false);
                      setOpenIndex(index);
                    }}
                  >
                    {content}
                  </button>
                )}
              </Fragment>
            );
          })}
        </div>
      </Popup>
      {modal ? (
        <Modal
          isOpen
          onClose={closeModal}
          title={modal.title}
          subtitle={modal.subtitle}
          size={modal.size}
        >
          <ModalCloseContext.Provider value={modal.closeOnSuccess === false ? null : closeModal}>
            {modal.content}
          </ModalCloseContext.Provider>
        </Modal>
      ) : null}
    </>
  );
}
