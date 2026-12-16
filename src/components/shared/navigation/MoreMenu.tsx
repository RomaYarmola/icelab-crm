"use client";

import Link from "next/link";
import { Fragment } from "react";
import { usePathname } from "next/navigation";
import { NAV_ITEMS, NavItem as NavItemData } from "@/constants/navigation";
import { cn } from "@/utils/cn";
import { isActivePath } from "@/utils/navigation";
import LogoutIcon from "../icons/LogoutIcon";
import Text from "../texts/Text";
import NavAction from "./NavAction";
import NavItem from "./NavItem";

interface MoreMenuProps {
  fullName: string;
  email: string | null;
  roleLabel: string;
  locationLabel: string;
  /** Розділи, які не вмістились у нижню панель (наприклад, «Оплати» власника). */
  extraItems: NavItemData[];
  signOutAction: () => Promise<void>;
}

/**
 * Вміст меню «Ще»: хто увійшов, розділи, яких немає в нижній панелі, і вихід. Пункти мають єдиний
 * вигляд пункту меню (NavItem, NavAction, `variant="popup"`).
 * Показується в попапі «Ще» на телефоні (BottomNav), у попапі мітки користувача в шапці на ширшому
 * екрані (UserMenu, без розділів) і на сторінці `/profile` (прямий перехід).
 */
export default function MoreMenu({
  fullName,
  email,
  roleLabel,
  locationLabel,
  extraItems,
  signOutAction,
}: MoreMenuProps) {
  const pathname = usePathname();

  return (
    <div className="flex w-full flex-col gap-1">
      {/* Профіль веде на сторінку «Ще»: там дані користувача і зміна пароля. */}
      <Link
        href={NAV_ITEMS.more.href}
        aria-label={`Профіль: ${fullName}`}
        className={cn(
          "flex min-w-0 flex-col rounded-field px-3.5 py-2.5 transition",
          pathname === NAV_ITEMS.more.href ? "bg-blue-soft" : "hover:bg-ice",
        )}
      >
        <Text variant="label" className="truncate">
          {fullName}
        </Text>
        <Text variant="small" className="truncate">
          {roleLabel} · {locationLabel}
        </Text>
        {email ? (
          <Text variant="small" className="truncate">
            {email}
          </Text>
        ) : null}
      </Link>

      <hr className="mx-1 my-1.5 border-grey-border" />

      {extraItems.map((item) => (
        <Fragment key={item.id}>
          {/* Перед «Журналом змін» починається службова частина меню: відділяємо її рискою, як у бічній панелі. */}
          {item.id === "audit" ? <hr className="mx-1 my-1.5 border-grey-border" /> : null}
          <NavItem item={item} variant="popup" isActive={isActivePath(pathname, item.href)} />
        </Fragment>
      ))}

      <form action={signOutAction}>
        <NavAction type="submit" icon={<LogoutIcon className="size-5" />}>
          Вийти
        </NavAction>
      </form>
    </div>
  );
}
