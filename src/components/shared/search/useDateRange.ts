"use client";

import { useCallback, useRef } from "react";

/**
 * Період із двох полів `from` і `to`, які вже показують типові дати (D396). Після зміни будь-якого
 * віддає обидві видимі дати: якщо записати лише змінену, друга межа лишиться відкритою, хоча в полі
 * стоїть дата. Очищене поле дає `null`, тобто період без цієї межі.
 */
export function useDateRange(
  onChange: (range: { from: string | null; to: string | null }) => void,
) {
  const rangeRef = useRef<HTMLDivElement>(null);
  const applyRange = useCallback(() => {
    const shown = (name: string) =>
      rangeRef.current?.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.value || null;
    onChange({ from: shown("from"), to: shown("to") });
  }, [onChange]);
  return { rangeRef, applyRange };
}
