"use client";

import { createContext, useContext } from "react";

/**
 * Закрити вікно, у якому стоїть форма (D320). `ModalButton` дає її вмісту, щоб `FormMessage` після
 * успіху закривав вікно сам (повідомлення лишається внизу екрана). Поза вікном `null`.
 */
export const ModalCloseContext = createContext<(() => void) | null>(null);

/** Вміст відкрито у вікні за адресою (`RouteModal`): «назад» зверху тоді зайвий. */
export const RouteModalContext = createContext(false);

export const useCloseModal = () => useContext(ModalCloseContext);
export const useIsInRouteModal = () => useContext(RouteModalContext);
