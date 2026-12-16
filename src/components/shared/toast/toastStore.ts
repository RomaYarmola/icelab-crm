/**
 * Черга повідомлень унизу екрана (toast). Звичайний модуль без React: `showToast` можна викликати з
 * будь-якого клієнтського коду, а `Toaster` підписується на зміни через `useSyncExternalStore`.
 */
export interface ToastItem {
  id: number;
  message: string;
}

/** Скільки повідомлення висить на екрані, мс. */
export const TOAST_LIFETIME_MS = 4000;
/** Більше трьох одночасно не показуємо: старші зникають. */
const MAX_TOASTS = 3;

let toasts: ToastItem[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function subscribeToasts(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getToasts(): ToastItem[] {
  return toasts;
}

const EMPTY: ToastItem[] = [];
export function getServerToasts(): ToastItem[] {
  return EMPTY;
}

export function dismissToast(id: number): void {
  toasts = toasts.filter((toast) => toast.id !== id);
  emit();
}

/** Показує коротке повідомлення про успіх: «Зміни збережено.». Зникає саме. */
export function showToast(message: string): void {
  const id = nextId++;
  toasts = [...toasts, { id, message }].slice(-MAX_TOASTS);
  emit();
  setTimeout(() => dismissToast(id), TOAST_LIFETIME_MS);
}
