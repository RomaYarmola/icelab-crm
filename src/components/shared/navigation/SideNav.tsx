"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { NAV_GROUPS, NAV_ITEMS, NavItem as NavItemData, NavItemId } from "@/constants/navigation";
import { cn } from "@/utils/cn";
import { getInitial } from "@/utils/initials";
import { isActivePath } from "@/utils/navigation";
import LogoutIcon from "../icons/LogoutIcon";
import SettingsIcon from "../icons/SettingsIcon";
import Logo from "../logo/Logo";
import NavItem from "./NavItem";
import SideNavGroup from "./SideNavGroup";

interface SideNavProps {
  items: NavItemData[];
  userName: string;
  /** Роль і локація: «Менеджер · Київ». */
  userDescription: string;
  /** Числа біля пунктів (D342): «Виробництво», «Оплати». */
  counts?: Partial<Record<NavItemId, number>>;
  signOutAction: () => Promise<void>;
}

/** Кругла кнопка з іконкою на темній панелі (налаштування, вихід). */
const panelIconClassName =
  "relative grid size-9 shrink-0 place-items-center rounded-full text-ice/80 transition hover:bg-ice/14 hover:text-white after:absolute after:-inset-1 active:scale-[98%]";

/**
 * Темна бічна панель комп'ютера (від lg, D313): логотип, розділи, групи «Звіти» й
 * «Адміністрування», що згортаються, і блок користувача внизу з налаштуваннями й виходом.
 */
export default function SideNav({
  items,
  userName,
  userDescription,
  counts,
  signOutAction,
}: SideNavProps) {
  const pathname = usePathname();
  const navRef = useRef<HTMLElement>(null);
  const activeId = items.find((item) => isActivePath(pathname, item.href))?.id ?? null;
  const groupedIds = new Set(NAV_GROUPS.flatMap((group) => group.items));
  const mainItems = items.filter((item) => !groupedIds.has(item.id));
  const groups = NAV_GROUPS.map((group) => ({
    group,
    // Порядок пунктів як у меню ролі, а не як у переліку групи.
    items: items.filter((item) => group.items.includes(item.id)),
  })).filter(({ items: groupItems }) => groupItems.length > 0);
  const isProfile = pathname === NAV_ITEMS.more.href;

  // Активний пункт завжди видно (D342), як у прототипі: якщо він нижче краю меню (під блоком
  // користувача), меню прокручується до нього. Група з ним розгортається плавно, тому чекаємо її.
  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const timer = window.setTimeout(() => {
      const active = nav.querySelector<HTMLElement>('[aria-current="page"]');
      if (!active) return;
      const navBox = nav.getBoundingClientRect();
      const box = active.getBoundingClientRect();
      // Низ меню м'яко зникає (1.5rem), тому пункт має стати вище цієї смуги.
      const fade = 24;
      if (box.bottom > navBox.bottom - fade) nav.scrollTop += box.bottom - navBox.bottom + fade;
      else if (box.top < navBox.top) nav.scrollTop -= navBox.top - box.top;
    }, 320);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  return (
    <aside className="fixed inset-y-0 left-0 isolate z-40 hidden w-sidebar flex-col overflow-clip bg-gradient-sidebar px-4.5 pt-7 pb-4.5 text-white lg:flex">
      {/* Світлі плями на темному тлі, як у дизайні. Вони виходять за край панелі, тому в неї
          overflow-clip, а не overflow-hidden: інакше фокус прокручував би саму панель. */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -top-65 -left-65 -z-10 size-130 rounded-full bg-glow-sidebar-top"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -right-70 -bottom-50 -z-10 size-110 rounded-full bg-glow-sidebar-bottom"
      />

      <Link href={NAV_ITEMS.orders.href} className="w-fit px-3.5 pb-7.5" aria-label="IceLab">
        <Logo variant="white" priority />
      </Link>

      {/* Коли пунктів більше, ніж вміщається, меню гортається; низ м'яко зникає. */}
      <nav
        ref={navRef}
        aria-label="Основне меню"
        className="-mx-1 mb-4 min-h-0 flex-1 overflow-y-auto px-1 mask-b-from-[calc(100%-1.5rem)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <ul className="flex flex-col gap-0.5">
          {mainItems.map((item) => (
            <li key={item.id}>
              <NavItem
                item={item}
                variant="side"
                isActive={item.id === activeId}
                count={counts?.[item.id]}
              />
            </li>
          ))}
        </ul>
        {groups.map(({ group, items: groupItems }) => (
          <div key={group.id} className="mt-3 border-t border-blue-light/12 pt-3">
            <SideNavGroup group={group} items={groupItems} activeId={activeId} />
          </div>
        ))}
      </nav>

      <div className="flex shrink-0 items-center gap-2 rounded-full border border-blue-light/16 bg-ice/8 p-2">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-gradient-avatar font-bold">
          {getInitial(userName)}
        </span>
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-body font-semibold">{userName}</p>
          <p className="truncate text-small text-ice/62">{userDescription}</p>
        </div>
        <Link
          href={NAV_ITEMS.more.href}
          aria-label="Профіль і налаштування"
          title="Налаштування"
          aria-current={isProfile ? "page" : undefined}
          className={cn(panelIconClassName, isProfile && "bg-ice/14 text-white")}
        >
          <SettingsIcon className="size-4.75" />
        </Link>
        <form action={signOutAction} className="flex">
          <button type="submit" aria-label="Вийти" title="Вийти" className={panelIconClassName}>
            <LogoutIcon className="size-4.75" />
          </button>
        </form>
      </div>
    </aside>
  );
}
