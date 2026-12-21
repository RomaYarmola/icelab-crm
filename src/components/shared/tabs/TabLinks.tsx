import Link from "next/link";
import { cn } from "@/utils/cn";

export interface TabLinkItem {
  id: string;
  label: string;
  href: string;
  /** Лічильник у кружечку після підпису (скільки чернеток чекає). Нуль не показуємо. */
  count?: number;
}

interface TabLinksProps {
  items: TabLinkItem[];
  activeId: string;
  /** Назва групи вкладок для екранних читалок. */
  label: string;
  /**
   * `plain`: вкладки за шириною підписів, активна на тлі `ice` (розділи сторінки). `primary`:
   * головні розділи екрана, активна з градієнтом бренду (замовлення, D317); за шириною підписів,
   * як у прототипі (D324), а на телефоні на всю ширину, щоб усі вкладки було видно (D346). Вільне місце
   * ділиться порівну між відступами, а не ширина між вкладками: довгий підпис не торкається країв (D376).
   */
  variant?: "plain" | "primary" | "side";
  className?: string;
}

/**
 * Вкладки-посилання: кожна вкладка має власну адресу (`?tab=`), тож стан зберігається в адресі,
 * «Назад» працює, а сторінку можна надіслати. Назви не обрізаємо: коли вкладки не вміщаються
 * (вузький екран), рядок гортається вліво-вправо. Вигляд як у дизайні: вкладки в білій «таблетці»,
 * активна на тлі `ice`.
 */
export default function TabLinks({
  items,
  activeId,
  label,
  variant = "plain",
  className,
}: TabLinksProps) {
  const isPrimary = variant === "primary";
  // `side`: перелік зліва від панелі (довідники на комп’ютері, D319), пункти на всю ширину.
  const isSide = variant === "side";
  return (
    <nav
      aria-label={label}
      className={cn(
        "max-w-full overflow-x-auto rounded-full border border-grey-border bg-white p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        "w-fit",
        isPrimary && "max-md:w-full",
        isSide && "w-full rounded-card p-2",
        className,
      )}
    >
      <ul
        className={cn(
          "flex gap-1",
          "min-w-max",
          isPrimary && "max-md:min-w-0",
          isSide && "min-w-0 flex-col",
        )}
      >
        {items.map((item) => {
          const isActive = item.id === activeId;
          return (
            <li key={item.id} className={cn(isPrimary && "max-md:flex-auto")}>
              <Link
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                replace
                scroll={false}
                className={cn(
                  // 36 px у білій «таблетці» з відступом 4 px; зону натискання `after` розширює до 44 px (ТЗ).
                  "relative flex h-9 items-center justify-center gap-2 rounded-full px-4 text-button whitespace-nowrap transition after:absolute after:inset-x-0 after:-inset-y-1 active:scale-[98%]",
                  isPrimary && "h-10 max-md:gap-1 max-md:px-1.5 max-md:text-small",
                  isSide && "h-11 justify-between rounded-field px-3.5",
                  isActive
                    ? isPrimary
                      ? "bg-gradient-button text-white shadow-button"
                      : "bg-ice text-navy"
                    : "text-grey-text hover:text-navy",
                )}
              >
                {item.label}
                {item.count ? (
                  <span
                    className={cn(
                      "inline-grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-small font-semibold",
                      isPrimary && "max-md:px-1",
                      // Активна вкладка: синій кружечок з білою цифрою, як у прототипі (D326).
                      // Бічний список (довідники): сіре число без кружечка (D349).
                      isSide
                        ? "text-grey-muted"
                        : isActive && isPrimary
                          ? "bg-white/18 text-white"
                          : isActive
                            ? "bg-blue text-white"
                            : "bg-blue-soft text-blue",
                    )}
                  >
                    {item.count}
                  </span>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
