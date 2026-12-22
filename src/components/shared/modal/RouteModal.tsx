"use client";

import { usePathname } from "next/navigation";
import { ReactNode, Suspense, useEffect, useState } from "react";
import Loader from "../loader/Loader";
import Modal from "./Modal";
import { RouteModalContext } from "./modalContext";
import { useRouteModalApi } from "./RouteModalProvider";

interface RouteModalProps {
  title: string;
  subtitle?: ReactNode;
  size?: "md" | "wide";
  variant?: "center" | "side";
  children: ReactNode;
}

/**
 * Сторінка у вікні поверх списку (D320): замовлення, нове замовлення, бокс, користувач. Адреса в
 * браузері та сама, що й у сторінки, тож посилання можна переслати, а оновлення сторінки
 * відкриває її звичайною сторінкою. Закриття повертає до списку. Заголовок бере сама сторінка, тож
 * у шапці вікна лише «Закрити». Перехід на іншу сторінку прибирає вікно: слот `modal` при
 * переході всередині застосунку зберігає попередній вміст, а «ловець усіх адрес» у слоті суворе
 * зіставлення маршрутів Next 16 не дозволяє (він забирав би `/login` і `/scan`). Вікно з'являється
 * одразу після кліку, а поки сторінка вантажиться, у ньому індикатор (D382).
 */
export default function RouteModal({ title, subtitle, size, variant, children }: RouteModalProps) {
  const api = useRouteModalApi();
  const pathname = usePathname();
  const [ownPathname] = useState(pathname);
  const isCurrent = pathname === ownPathname;
  const register = api?.register;
  useEffect(() => (isCurrent ? register?.() : undefined), [register, isCurrent]);
  if (!isCurrent) return null;
  return (
    <RouteModalContext.Provider value>
      <Modal
        isOpen
        onClose={() => api?.close()}
        title={title}
        isTitleHidden
        subtitle={subtitle}
        size={size}
        variant={variant}
      >
        <Suspense fallback={<Loader />}>{children}</Suspense>
      </Modal>
    </RouteModalContext.Provider>
  );
}
