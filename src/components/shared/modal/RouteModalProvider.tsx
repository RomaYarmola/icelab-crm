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

/** Номер запису історії браузера (Navigation API); де його немає, `undefined`. */
function historyIndex(): number | undefined {
  const navigation = (window as { navigation?: { currentEntry?: { index: number } | null } })
    .navigation;
  return navigation?.currentEntry?.index;
}

/**
 * Пам'ятає сторінку під вікном за адресою (D320, D321). Закриття вікна повертає «назад» рівно на
 * стільки записів історії, скільки додали переходи у вікні: сторінка лишається прокрученою як була,
 * а перемикання вкладок у вікні (заміна адреси, картка клієнта) запису не додає. Де браузер не
 * каже номер запису, вікно, відкрите одним переходом, закриває «назад», інакше перехід на сторінку,
 * з якої його відкрили.
 */
export default function RouteModalProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const openCount = useRef(0);
  const steps = useRef(0);
  const pageHref = useRef<string | null>(null);
  const pageIndex = useRef<number | undefined>(undefined);

  // Лічильник читаємо наступним завданням: зміна `?tab=` у вікні створює сторінку у вікні заново,
  // і на мить вікно не зареєстроване. Без затримки сторінкою під вікном стала б сама картка.
  useEffect(() => {
    const href = `${window.location.pathname}${window.location.search}`;
    const index = historyIndex();
    const timer = window.setTimeout(() => {
      if (openCount.current === 0) {
        pageHref.current = href;
        pageIndex.current = index;
        steps.current = 0;
      } else {
        steps.current += 1;
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [pathname, searchParams]);

  const register = useCallback(() => {
    openCount.current += 1;
    return () => {
      openCount.current -= 1;
    };
  }, []);

  const close = useCallback(() => {
    const index = historyIndex();
    if (index !== undefined && pageIndex.current !== undefined && index > pageIndex.current) {
      window.history.go(pageIndex.current - index);
    } else if (steps.current <= 1 || !pageHref.current) router.back();
    else router.push(pageHref.current, { scroll: false });
  }, [router]);

  const api = useMemo(() => ({ register, close }), [register, close]);
  return <RouteModalApiContext.Provider value={api}>{children}</RouteModalApiContext.Provider>;
}
