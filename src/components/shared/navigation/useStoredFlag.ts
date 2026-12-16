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
 * Значення, збережене на пристрої (`localStorage`): вигляд списку «картки / таблиця». Поки сторінка
 * рендериться на сервері й до першого читання, діє `fallback`, тож розмітка сервера й браузера
 * збігається. Значення поза `allowed` (старе чи зіпсоване) теж дає `fallback`.
 */
export function useStoredValue<T extends string>(
  key: string,
  fallback: T,
  allowed: readonly T[],
): [T, (value: T) => void] {
  const stored = useSyncExternalStore(
    subscribe,
    () => window.localStorage.getItem(key),
    () => null,
  );
  const value = allowed.includes(stored as T) ? (stored as T) : fallback;
  const setValue = useCallback(
    (next: T) => {
      window.localStorage.setItem(key, next);
      window.dispatchEvent(new Event(CHANGE_EVENT));
    },
    [key],
  );
  return [value, setValue];
}

const FLAG_VALUES = ["1", "0"] as const;

/**
 * Так / ні, збережене на пристрої: наприклад, чи згорнута група бічної панелі. Обгортка над
 * `useStoredValue`.
 */
export function useStoredFlag(key: string, fallback: boolean): [boolean, (value: boolean) => void] {
  const [stored, setStored] = useStoredValue(key, fallback ? "1" : "0", FLAG_VALUES);
  const setValue = useCallback((next: boolean) => setStored(next ? "1" : "0"), [setStored]);
  return [stored === "1", setValue];
}
