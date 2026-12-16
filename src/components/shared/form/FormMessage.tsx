"use client";

import { useEffect } from "react";
import type { FormState } from "@/utils/formState";
import Notification from "../notification/Notification";
import { useCloseModal } from "../modal/modalContext";
import { showToast } from "../toast/toastStore";

interface FormMessageProps {
  state: FormState;
  className?: string;
}

/**
 * Результат відправки форми (D313). Помилка лишається під формою червоним блоком: її треба
 * прочитати й виправити. Успіх показується коротким повідомленням унизу екрана (toast), як у
 * дизайні, і зникає сам. Форма у вікні (`ModalButton`) після успіху закриває вікно (D320).
 * Порожнє до відправки.
 */
export default function FormMessage({ state, className }: FormMessageProps) {
  const closeModal = useCloseModal();
  // Кожна відправка дає новий об'єкт стану, тож однакове «Зміни збережено.» показується щоразу.
  useEffect(() => {
    if (state.status !== "success") return;
    if (state.message) showToast(state.message);
    closeModal?.();
  }, [state, closeModal]);

  if (state.status !== "error" || !state.message) return null;
  return (
    <Notification variant="error" className={className}>
      {state.message}
    </Notification>
  );
}
