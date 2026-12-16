"use client";

import { NavGroup, NavItem as NavItemData } from "@/constants/navigation";
import { cn } from "@/utils/cn";
import ChevronIcon from "../icons/ChevronIcon";
import NavItem from "./NavItem";
import { useStoredFlag } from "./useStoredFlag";

interface SideNavGroupProps {
  group: NavGroup;
  items: NavItemData[];
  /** Id активного розділу: група з ним завжди розгорнута. */
  activeId: string | null;
}

/**
 * Група бічної панелі, що згортається (D313): назва великими літерами, поки згорнута, лічильник
 * пунктів і стрілка. Стан пам'ятає пристрій. Група з поточною сторінкою розгорнута завжди.
 * Згорнуті пункти недоступні з клавіатури (visibility), розгортання плавне.
 */
export default function SideNavGroup({ group, items, activeId }: SideNavGroupProps) {
  const [isStoredOpen, setStoredOpen] = useStoredFlag(
    `icelab-nav-${group.id}`,
    group.isOpenByDefault,
  );
  const hasActive = items.some((item) => item.id === activeId);
  const isOpen = hasActive || isStoredOpen;
  const contentId = `side-nav-${group.id}`;

  return (
    <div className="flex flex-col">
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={contentId}
        onClick={() => setStoredOpen(!isOpen)}
        className="flex h-8.5 w-full items-center gap-2 rounded-full pr-3 pl-4 text-left text-overline text-blue-light/70 uppercase transition hover:bg-ice/6 hover:text-blue-light"
      >
        {group.label}
        {isOpen ? null : (
          <span className="inline-grid h-5 min-w-5 place-items-center rounded-full bg-blue-light/14 px-1.5 tracking-normal text-blue-light">
            {items.length}
          </span>
        )}
        <ChevronIcon className={cn("ml-auto size-4 transition", isOpen && "rotate-180")} />
      </button>
      <div
        id={contentId}
        className={cn(
          "grid transition-[grid-template-rows]",
          isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        )}
      >
        <ul
          className={cn(
            "flex min-h-0 flex-col gap-0.5 overflow-hidden transition-[visibility]",
            isOpen ? "visible pt-1" : "invisible",
          )}
        >
          {items.map((item) => (
            <li key={item.id}>
              <NavItem item={item} variant="side" isActive={item.id === activeId} />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
