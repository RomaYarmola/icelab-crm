"use client";

import { usePathname } from "next/navigation";
import { ReactNode, useState } from "react";
import { cn } from "@/utils/cn";
import {
  ButtonSize,
  ButtonVariant,
  getButtonClassName,
  getIconButtonClassName,
} from "../buttons/buttonStyles";
import Modal from "./Modal";
import { ModalCloseContext } from "./modalContext";

interface ModalButtonProps {
  /** Підпис кнопки, що відкриває вікно. */
  label: ReactNode;
  /** Заголовок вікна. */
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  size?: "md" | "wide";
  variant?: "center" | "side";
  buttonVariant?: ButtonVariant;
  buttonSize?: ButtonSize;
  icon?: ReactNode;
  /**
   * `icon`: кругла кнопка лише зі значком (`icon`), підпис іде в `aria-label` і підказку, як «?» у
   * шапці (D323). За замовчуванням кнопка з текстом.
   */
  trigger?: "button" | "icon";
  fullWidth?: boolean;
  /**
   * Після успішної відправки форми вікно закривається само, а «Збережено» видно внизу екрана.
   * `false` для вікон, де після відправки є що прочитати (новий пароль, код для Telegram).
   */
  closeOnSuccess?: boolean;
  className?: string;
}

/**
 * Кнопка, що відкриває вікно з формою чи деталями (D320), як `UI.modal` у прототипі. Замінює
 * розкривний блок там, де в прототипі вікно: нова ціна, прийом готівки, фільтри тощо. Вміст
 * будується лише у відкритому вікні, тож кожне відкриття починається з чистої форми.
 */
export default function ModalButton({
  label,
  title,
  subtitle,
  children,
  size,
  variant,
  buttonVariant = "outline",
  buttonSize = "md",
  icon,
  trigger = "button",
  fullWidth = false,
  closeOnSuccess = true,
  className,
}: ModalButtonProps) {
  const [isOpen, setIsOpen] = useState(false);
  const close = () => setIsOpen(false);
  // Перехід з вікна на іншу сторінку («Відкрити» в журналі) закриває вікно: інакше воно лишилось
  // би під новою сторінкою, відкритою теж вікном.
  const pathname = usePathname();
  const [openedAt, setOpenedAt] = useState(pathname);
  if (openedAt !== pathname) {
    setOpenedAt(pathname);
    if (isOpen) setIsOpen(false);
  }
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(true)}
        aria-label={trigger === "icon" && typeof label === "string" ? label : undefined}
        title={trigger === "icon" && typeof label === "string" ? label : undefined}
        className={cn(
          trigger === "icon"
            ? getIconButtonClassName({ variant: "outline" })
            : getButtonClassName({ variant: buttonVariant, size: buttonSize, fullWidth }),
          className,
        )}
      >
        {icon}
        {trigger === "icon" ? null : <span>{label}</span>}
      </button>
      <Modal
        isOpen={isOpen}
        onClose={close}
        title={title}
        subtitle={subtitle}
        size={size}
        variant={variant}
      >
        {isOpen ? (
          <ModalCloseContext.Provider value={closeOnSuccess ? close : null}>
            {children}
          </ModalCloseContext.Provider>
        ) : null}
      </Modal>
    </>
  );
}
