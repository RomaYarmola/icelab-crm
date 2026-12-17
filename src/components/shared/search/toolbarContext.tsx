"use client";

import { createContext, ReactNode } from "react";

/**
 * Як показати «Фільтри» (D344): `button` кнопкою з підписом у рядку над списком, `icon` значком
 * усередині поля пошуку на телефоні, як `.f-in` у прототипі.
 */
export const FiltersTriggerContext = createContext<"button" | "icon">("button");

/** Поле пошуку має значок фільтрів праворуч на телефоні: місце під ним і зсув кнопки «очистити». */
export const SearchInsetContext = createContext(false);

/** Обгортка для `ListToolbar` (серверний компонент): «Фільтри» всередині значком. */
export function FiltersAsIcon({ children }: { children: ReactNode }) {
  return <FiltersTriggerContext.Provider value="icon">{children}</FiltersTriggerContext.Provider>;
}

/** Обгортка для `ListToolbar`: поле пошуку зі значком фільтрів усередині на телефоні. */
export function SearchWithInset({ children }: { children: ReactNode }) {
  return <SearchInsetContext.Provider value>{children}</SearchInsetContext.Provider>;
}
