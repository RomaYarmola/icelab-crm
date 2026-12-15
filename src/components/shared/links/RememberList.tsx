"use client";

import { useSearchParams } from "next/navigation";
import { useEffect } from "react";
import type { RememberedList } from "@/utils/listMemory";
import { rememberList } from "./rememberedList";

/**
 * Невидимий: запам'ятовує пошук і фільтри списку щоразу, коли вони змінюються. Без параметрів
 * запам'ятовується порожній стан, тож вхід у розділ зі сторінки меню скидає фільтри.
 */
export default function RememberList({ list }: { list: RememberedList }) {
  const search = useSearchParams().toString();
  useEffect(() => {
    rememberList(list, search);
  }, [list, search]);
  return null;
}
