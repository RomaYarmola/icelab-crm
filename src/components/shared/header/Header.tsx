"use client";

import { usePathname } from "next/navigation";
import { ReactNode } from "react";
import { APP_NAME } from "@/constants/constants";
import { NavItem } from "@/constants/navigation";
import { isActivePath } from "@/utils/navigation";
import Logo from "../logo/Logo";
import HeaderMenu from "./HeaderMenu";
import { PAGE_ACTIONS_ID } from "./PageActions";

interface HeaderProps {
  /** Усі розділи користувача: за ними підбираємо заголовок поточної сторінки. */
  items: NavItem[];
  /** Локація в шапці: підпис (`Tag`) або вибір (`LocationSelect`), залежно від ролі. */
  location: ReactNode;
  /**
   * Розділи, де дані ділить локація (D323): лише там у шапці вибір локації. На решті (клієнти,
   * прайс, журнал…) вибір нічого не змінює, тому його немає, як у прототипі.
   */
  locationPaths: string[];
  /** Мітка користувача з меню (`UserMenu`): видно лише від `sm` до `lg`, де в нижній панелі немає «Ще». */
  userMenu?: ReactNode;
}

/**
 * Верхній рядок: назва розділу, справа дії сторінки, локація і (на ширшому екрані) мітка користувача. На телефоні
 * й планшеті липкий, на напівпрозорому тлі сторінки; на комп'ютері (від lg) звичайний заголовок
 * сторінки без тла. Знак IceLab лише на планшеті (як у дизайні).
 */
export default function Header({ items, location, locationPaths, userMenu }: HeaderProps) {
  const pathname = usePathname();
  const current = items.find((item) => isActivePath(pathname, item.href));
  const hasLocation = locationPaths.some((path) => isActivePath(pathname, path));

  return (
    <header className="sticky top-0 z-30 bg-ice/90 pt-[env(safe-area-inset-top)] backdrop-blur-md lg:static lg:bg-transparent lg:backdrop-blur-none">
      <div className="flex h-16 items-center justify-between gap-2 px-4 max-2xs:gap-1.5 max-2xs:px-3 md:px-6 lg:h-auto lg:pt-6 xl:px-8 xl:pt-7">
        <div className="flex min-w-0 items-center gap-2.5">
          <Logo variant="mark" priority className="hidden md:block lg:hidden" />
          <h1 className="truncate text-h1 text-navy">
            {current?.title ?? current?.label ?? APP_NAME}
          </h1>
        </div>
        {/* На телефоні проміжки 8 px: так назва розділу вміщається поруч із локацією й «⋯» (D340). */}
        <div className="flex shrink-0 items-center gap-2 max-2xs:gap-1.5 md:gap-2.5">
          {/* Порядок як у прототипі: «?», «Завантажити», локація, головна кнопка. Дії сторінки
              (`PageActions`) стають у рядок разом із локацією (`contents`), місце задає `order-*`. */}
          {hasLocation ? <div className="order-3">{location}</div> : null}
          <div id={PAGE_ACTIONS_ID} className="contents" />
          <HeaderMenu />
          {userMenu ? <div className="hidden sm:block lg:hidden">{userMenu}</div> : null}
        </div>
      </div>
    </header>
  );
}
