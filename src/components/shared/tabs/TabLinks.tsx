import Link from "next/link";
import { cn } from "@/utils/cn";

export interface TabLinkItem {
  id: string;
  label: string;
  href: string;
}

interface TabLinksProps {
  items: TabLinkItem[];
  activeId: string;
  /** Назва групи вкладок для екранних читалок. */
  label: string;
  className?: string;
}

/**
 * Вкладки-посилання: кожна вкладка має власну адресу (`?tab=`), тож стан зберігається в адресі,
 * «Назад» працює, а сторінку можна надіслати. Назви не обрізаємо: коли вкладки не вміщаються
 * (вузький екран), рядок гортається вліво-вправо. Вигляд як у дизайні: вкладки в білій «таблетці»,
 * активна на тлі `ice`.
 */
export default function TabLinks({ items, activeId, label, className }: TabLinksProps) {
  return (
    <nav
      aria-label={label}
      className={cn(
        "w-fit max-w-full overflow-x-auto rounded-full border border-grey-border bg-white p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        className,
      )}
    >
      <ul className="flex min-w-max gap-1">
        {items.map((item) => {
          const isActive = item.id === activeId;
          return (
            <li key={item.id}>
              <Link
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                replace
                scroll={false}
                className={cn(
                  // 36 px у білій «таблетці» з відступом 4 px; зону натискання `after` розширює до 44 px (ТЗ).
                  "relative flex h-9 items-center justify-center gap-2 rounded-full px-4 text-button whitespace-nowrap transition after:absolute after:inset-x-0 after:-inset-y-1 active:scale-[98%]",
                  isActive ? "bg-ice text-navy" : "text-grey-text hover:text-navy",
                )}
              >
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
