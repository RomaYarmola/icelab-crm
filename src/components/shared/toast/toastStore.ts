/**
 * Черга повідомлень унизу екрана (toast). Звичайний модуль без React: `showToast` можна викликати з
 * будь-якого клієнтського коду, а `Toaster` підписується на зміни через `useSyncExternalStore`.
 */
export interface ToastItem {
  id: number;
  message: string;
  /** `error`: не вдалося (червоний значок), читалка озвучує одразу. За замовчуванням успіх. */
  tone?: "success" | "error";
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

/**
 * Показує коротке повідомлення: «Зміни збережено.» або, з `tone: "error"`, що не вдалося (там, де
 * поруч з кнопкою немає місця для блоку помилки, як у значка експорту в шапці). Зникає саме.
 */
export function showToast(message: string, tone: ToastItem["tone"] = "success"): void {
  const id = nextId++;
  toasts = [...toasts, { id, message, tone }].slice(-MAX_TOASTS);
  emit();
  setTimeout(() => dismissToast(id), TOAST_LIFETIME_MS);
}
