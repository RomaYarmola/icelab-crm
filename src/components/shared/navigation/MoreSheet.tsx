"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV_GROUPS, NAV_ITEMS, NavItem as NavItemData } from "@/constants/navigation";
import { cn } from "@/utils/cn";
import { isActivePath } from "@/utils/navigation";
import ChevronIcon from "../icons/ChevronIcon";
import LogoutIcon from "../icons/LogoutIcon";
import NavIcon from "./NavIcon";

interface MoreSheetProps {
  /** Розділи, яких немає в нижній панелі телефона. */
  items: NavItemData[];
  fullName: string;
  initial: string;
  description: string;
  signOutAction: () => Promise<void>;
}

const cardClassName =
  "flex min-h-15 min-w-0 items-center gap-2.5 rounded-card border bg-white p-3 text-left transition hover:border-blue-light";

const iconCircleClassName =
  "grid size-9 shrink-0 place-items-center rounded-full bg-ice text-grey-text";

/**
 * Вміст нижнього вікна «Ще» на телефоні (D313): розділи картками по групах, як у бічній панелі
 * («Робота», «Звіти», «Адміністрування»), потім профіль і вихід. Поточний розділ із синьою рамкою.
 */
export default function MoreSheet({
  items,
  fullName,
  initial,
  description,
  signOutAction,
}: MoreSheetProps) {
  const pathname = usePathname();
  const grouped = new Set<string>(NAV_GROUPS.flatMap((group) => group.items));
  const groups = [
    { id: "work", label: "Робота", items: items.filter((item) => !grouped.has(item.id)) },
    ...NAV_GROUPS.map((group) => ({
      id: group.id,
      label: group.label,
      items: items.filter((item) => group.items.includes(item.id)),
    })),
  ].filter((group) => group.items.length > 0);

  return (
    <div className="flex flex-col gap-4">
      {groups.map((group) => (
        <section
          key={group.id}
          aria-labelledby={`more-${group.id}`}
          className="flex flex-col gap-2"
        >
          <h3 id={`more-${group.id}`} className="text-overline text-grey-muted uppercase">
            {group.label}
          </h3>
          <ul className="grid grid-cols-2 gap-2">
            {group.items.map((item) => {
              const isActive = isActivePath(pathname, item.href);
              return (
                <li key={item.id} className="flex">
                  <Link
                    href={item.href}
                    aria-current={isActive ? "page" : undefined}
                    className={cn(
                      cardClassName,
                      "flex-1 gap-2 p-2.5",
                      isActive ? "border-blue" : "border-grey-border",
                    )}
                  >
                    <span className={cn(iconCircleClassName, "size-8")}>
                      <NavIcon id={item.id} className="size-5" />
                    </span>
                    <span className="min-w-0 text-small leading-tight font-semibold text-navy">
                      {item.label}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      <div className="flex flex-col gap-2">
        <Link
          href={NAV_ITEMS.more.href}
          aria-current={isActivePath(pathname, NAV_ITEMS.more.href) ? "page" : undefined}
          className={cn(
            cardClassName,
            "gap-3 px-4",
            isActivePath(pathname, NAV_ITEMS.more.href) ? "border-blue" : "border-grey-border",
          )}
        >
          <span
            aria-hidden="true"
            className="grid size-9 shrink-0 place-items-center rounded-full bg-gradient-avatar text-button font-bold text-white"
          >
            {initial}
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-body font-semibold text-navy">{fullName}</span>
            <span className="truncate text-small text-grey-muted">{description}</span>
          </span>
          <ChevronIcon className="size-5 shrink-0 -rotate-90 text-grey-muted" />
        </Link>
        <form action={signOutAction}>
          <button
            type="submit"
            className={cn(cardClassName, "w-full gap-3 border-grey-border px-4")}
          >
            <span className={iconCircleClassName}>
              <LogoutIcon className="size-5" />
            </span>
            <span className="text-body font-semibold text-navy">Вийти</span>
          </button>
        </form>
      </div>
    </div>
  );
}
