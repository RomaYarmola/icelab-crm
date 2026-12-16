"use client";

import { ReactNode, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

const noSubscribe = () => () => {};

/**
 * Переносить вміст у місце з `id` вище на сторінці (D323, D324): кнопки сторінки в шапку, перемикач
 * вигляду списку в рядок вкладок, як у прототипі. Місце малює той, хто будує рядок; без нього (на
 * сервері чи якщо рядка немає) вміст не показується.
 */
export default function SlotPortal({ id, children }: { id: string; children: ReactNode }) {
  const target = useSyncExternalStore(
    noSubscribe,
    () => document.getElementById(id),
    () => null,
  );
  return target ? createPortal(children, target) : null;
}
