"use client";

import { usePathname } from "next/navigation";
import { ReactNode, useState } from "react";
import { NAV_ITEMS, NavItem as NavItemData, NavItemId } from "@/constants/navigation";
import { isActivePath } from "@/utils/navigation";
import Modal from "../modal/Modal";
import NavItem from "./NavItem";

interface BottomNavProps {
  /** Усі розділи ролі в порядку меню (без «Ще»). */
  items: NavItemData[];
  /**
   * Розділи, які на вузькому екрані (телефон, до `sm`) не вмістились у панель і лежать у «Ще»
   * (наприклад, «Оплати» власника). Від `sm` вони стоять у панелі, а «Ще» зникає.
   */
  phoneOverflowIds?: NavItemId[];
  /**
   * Вміст нижнього вікна «Ще» (розділи, профіль, вихід). Збирається на сервері й передається сюди
   * готовим.
   * Якщо його немає, пункту «Ще» немає взагалі.
   */
  moreContent?: ReactNode;
}

/**
 * Нижня панель до `lg`. Телефон (до `sm`): до чотирьох розділів і «Ще», що відкриває нижнє вікно
 * «Розділи» з рештою розділів, профілем і виходом. Ширший екран
 * (від `sm`): усі розділи прямо в панелі, «Ще» немає (профіль і вихід у шапці, див. `UserMenu`).
 * На комп'ютері (від `lg`) замість неї бічна панель. Активний пункт позначає «таблетка» на м'якому
 * синьому тлі під значком (D313).
 */
export default function BottomNav({ items, phoneOverflowIds = [], moreContent }: BottomNavProps) {
  const pathname = usePathname();
  // Запам'ятовуємо, на якій сторінці відкрили «Ще»: після переходу на іншу він закривається сам,
  // без ефектів і ручного скидання стану.
  const [openedOnPath, setOpenedOnPath] = useState<string | null>(null);
  const isMoreOpen = openedOnPath === pathname;
  const hasMore = moreContent !== undefined;

  // Поки відкрите вікно «Ще», активне воно, а не розділ під ним. Розділ, якого на телефоні немає
  // в панелі (лежить у «Ще»: «Накладні», «Клієнти», адміністрування), теж підсвічує «Ще» (D342), як у
  // прототипі; від sm такий розділ стоїть у панелі сам і активний він.
  const activeSectionId = items.find((item) => isActivePath(pathname, item.href))?.id ?? null;
  const isInBar = activeSectionId !== null && !phoneOverflowIds.includes(activeSectionId);
  const isMoreActive = hasMore && (isMoreOpen || !isInBar);
  const activeId: NavItemId | null = isMoreOpen ? "more" : activeSectionId;

  return (
    <>
      <nav
        aria-label="Основне меню"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-grey-border bg-white/96 px-1 pt-1.5 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
      >
        <ul className="mx-auto flex max-w-xl justify-around">
          {items.map((item) => (
            <li
              key={item.id}
              className={
                phoneOverflowIds.includes(item.id)
                  ? "hidden min-w-0 flex-1 sm:flex"
                  : "flex min-w-0 flex-1"
              }
            >
              <NavItem item={item} variant="bar" isActive={item.id === activeId} />
            </li>
          ))}
          {hasMore ? (
            <li className="flex min-w-0 flex-1 sm:hidden">
              <NavItem
                item={NAV_ITEMS.more}
                variant="bar"
                isActive={isMoreActive}
                isExpanded={isMoreOpen}
                onClick={() => setOpenedOnPath(pathname)}
              />
            </li>
          ) : null}
        </ul>
      </nav>
      {hasMore ? (
        <Modal isOpen={isMoreOpen} onClose={() => setOpenedOnPath(null)} title="Розділи">
          {moreContent}
        </Modal>
      ) : null}
    </>
  );
}
