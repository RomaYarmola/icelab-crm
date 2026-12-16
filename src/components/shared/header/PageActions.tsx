"use client";

import { ReactNode, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

const noSubscribe = () => () => {};

/** Місце в шапці, куди сторінки кладуть свої дії (див. `Header`). */
export const PAGE_ACTIONS_ID = "page-actions";

/**
 * Дії сторінки в шапці праворуч від назви (D323), як у прототипі: «+ Нове замовлення», «?»,
 * «Завантажити». Шапку малює спільна оболонка, тож сторінка передає кнопки сюди, а вони
 * з'являються в шапці. Порядок: як у розмітці сторінки.
 */
export default function PageActions({ children }: { children: ReactNode }) {
  // Місце в шапці є, поки відкрита оболонка; на сервері його немає, тож там дії не малюємо.
  const target = useSyncExternalStore(
    noSubscribe,
    () => document.getElementById(PAGE_ACTIONS_ID),
    () => null,
  );
  return target ? createPortal(children, target) : null;
}
