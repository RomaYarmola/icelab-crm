"use client";

import { ReactNode, useSyncExternalStore } from "react";
import { REMEMBERED_LISTS, type RememberedList } from "@/utils/listMemory";
import BackLink from "./BackLink";
import { rememberedListHref } from "./rememberedList";

interface ListBackLinkProps {
  /** Список, до якого веде посилання. */
  list: RememberedList;
  /** Назва списку («Замовлення», «Клієнти»). */
  children: ReactNode;
}

// Сховище не змінюється, поки відкрито картку, тож стежити за ним не треба.
const subscribe = () => () => {};

/**
 * «Назад» зверху картки: веде до списку з тими ж пошуком і фільтрами, які там були. Сервер віддає
 * звичайну адресу списку, у браузері вона замінюється на запам'ятовану.
 */
export default function ListBackLink({ list, children }: ListBackLinkProps) {
  const href = useSyncExternalStore(
    subscribe,
    () => rememberedListHref(list),
    () => REMEMBERED_LISTS[list].base,
  );
  return <BackLink href={href}>{children}</BackLink>;
}
