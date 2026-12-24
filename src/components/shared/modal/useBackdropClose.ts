import { type MouseEvent, type PointerEvent, useRef } from "react";

/**
 * Закриття вікна кліком поза ним. Клік по самому `<dialog>`, а не по вмісту, це клік по затемненню.
 * Але коли текст виділяють мишкою й відпускають кнопку вже за краєм вікна, браузер теж надсилає
 * `click` на `<dialog>`, тож зважаємо й на те, де натиснули: закриваємо, лише якщо натиск теж був
 * поза вмістом (D390).
 */
export function useBackdropClose(onClose: () => void) {
  const pressedOutside = useRef(false);
  return {
    onPointerDown: (event: PointerEvent<HTMLDialogElement>) => {
      pressedOutside.current = event.target === event.currentTarget;
    },
    onClick: (event: MouseEvent<HTMLDialogElement>) => {
      const shouldClose = pressedOutside.current && event.target === event.currentTarget;
      pressedOutside.current = false;
      if (shouldClose) onClose();
    },
  };
}
