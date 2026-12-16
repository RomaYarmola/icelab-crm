"use client";

import { useCallback, useSyncExternalStore } from "react";

/** Подія, якою вкладка повідомляє власні підписки про зміну (подія `storage` приходить лише з інших вкладок). */
const CHANGE_EVENT = "icelab-stored-flag";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

/**
 * Так / ні, збережене на пристрої (`localStorage`): наприклад, чи згорнута група бічної панелі.
 * Поки сторінка рендериться на сервері й до першого читання, діє `fallback`, тож розмітка сервера
 * й браузера збігається.
 */
export function useStoredFlag(key: string, fallback: boolean): [boolean, (value: boolean) => void] {
  const stored = useSyncExternalStore(
    subscribe,
    () => window.localStorage.getItem(key),
    () => null,
  );
  const value = stored === null ? fallback : stored === "1";
  const setValue = useCallback(
    (next: boolean) => {
      window.localStorage.setItem(key, next ? "1" : "0");
      window.dispatchEvent(new Event(CHANGE_EVENT));
    },
    [key],
  );
  return [value, setValue];
}
