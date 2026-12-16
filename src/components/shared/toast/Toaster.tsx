"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { cn } from "@/utils/cn";
import CloseIcon from "../icons/CloseIcon";
import TickIcon from "../icons/TickIcon";
import { dismissToast, getServerToasts, getToasts, subscribeToasts } from "./toastStore";

/**
 * Місце для повідомлень унизу екрана (D313): темна «таблетка» з зеленою галочкою, як у дизайні
 * (помилка з червоним хрестиком, D323).
 * Стоїть один раз у кореневому layout. На телефоні над нижньою панеллю, на комп'ютері ближче до
 * низу. Область `role="status"` є завжди, тож екранна читалка озвучує кожне нове повідомлення.
 * Натискання ховає повідомлення одразу. Область стоїть у верхньому шарі браузера (popover), тож
 * повідомлення видно й над відкритим модальним вікном.
 */
export default function Toaster() {
  const toasts = useSyncExternalStore(subscribeToasts, getToasts, getServerToasts);
  const regionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const region = regionRef.current;
    if (!region || typeof region.showPopover !== "function") return;
    // Область відкрита завжди (порожня нічого не закриває), щоб читалка чула нові повідомлення.
    // З новим повідомленням відкриваємо заново: так вона стає над вікном, відкритим пізніше.
    if (region.matches(":popover-open")) region.hidePopover();
    region.showPopover();
  }, [toasts]);

  return (
    <div
      ref={regionRef}
      popover="manual"
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-auto bottom-[calc(5.75rem+env(safe-area-inset-bottom))] left-1/2 m-0 grid w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 gap-2 overflow-visible border-0 bg-transparent p-0 lg:bottom-7"
    >
      {toasts.map((toast) => (
        <button
          key={toast.id}
          type="button"
          onClick={() => dismissToast(toast.id)}
          className="pointer-events-auto flex min-h-12 animate-toast-in items-center gap-2.5 rounded-full bg-navy py-2 pr-5 pl-3.5 text-left text-body font-medium text-white shadow-floating"
        >
          <span
            aria-hidden="true"
            className={cn(
              "grid size-6 shrink-0 place-items-center rounded-full",
              toast.tone === "error" ? "bg-red-border" : "bg-green",
            )}
          >
            {toast.tone === "error" ? (
              <CloseIcon className="size-3.5" />
            ) : (
              <TickIcon className="size-3.5" />
            )}
          </span>
          {toast.message}
        </button>
      ))}
    </div>
  );
}
