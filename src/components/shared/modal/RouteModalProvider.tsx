"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
} from "react";

interface RouteModalApi {
  /** Вікно за адресою відкрилось; повертає «закрилось». */
  register: () => () => void;
  close: () => void;
}

const RouteModalApiContext = createContext<RouteModalApi | null>(null);

export const useRouteModalApi = () => useContext(RouteModalApiContext);

/**
 * Пам'ятає сторінку під вікном за адресою (D320). Закриття вікна, відкритого одним переходом, це
 * «назад» браузера (сторінка лишається прокрученою як була). Якщо у вікні вже були переходи
 * (збереження, редагування), «назад» повернув би попередній крок, тож тоді переходимо на сторінку,
 * з якої вікно відкрили.
 */
export default function RouteModalProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const openCount = useRef(0);
  const steps = useRef(0);
  const pageHref = useRef<string | null>(null);

  // Ефект вікна (дочірній) спрацьовує раніше за цей, тож при відкритті лічильник уже не нуль.
  useEffect(() => {
    if (openCount.current === 0) {
      pageHref.current = `${window.location.pathname}${window.location.search}`;
      steps.current = 0;
    } else {
      steps.current += 1;
    }
  }, [pathname, searchParams]);

  const register = useCallback(() => {
    openCount.current += 1;
    return () => {
      openCount.current -= 1;
    };
  }, []);

  const close = useCallback(() => {
    if (steps.current <= 1 || !pageHref.current) router.back();
    else router.push(pageHref.current, { scroll: false });
  }, [router]);

  const api = useMemo(() => ({ register, close }), [register, close]);
  return <RouteModalApiContext.Provider value={api}>{children}</RouteModalApiContext.Provider>;
}
