import Link from "next/link";
import { NavItem as NavItemData } from "@/constants/navigation";
import {
  barItemClassName,
  barPillClassName,
  popupItemClassName,
  sideCountClassName,
  sideItemClassName,
} from "./navItemStyles";
import NavIcon from "./NavIcon";

interface NavItemProps {
  item: NavItemData;
  isActive: boolean;
  /**
   * `bar`: нижня панель телефона (значок у «таблетці» над підписом), `popup`: список у попапі,
   * `side`: темна бічна панель комп'ютера.
   */
  variant: "bar" | "popup" | "side";
  /**
   * Якщо передано (лише для нижньої панелі), пункт стає кнопкою, що відкриває попап, а не
   * посиланням. Так працює «Ще».
   */
  onClick?: () => void;
  /** Попап пункта зараз відкритий (для екранних читалок). */
  isExpanded?: boolean;
  /** Число справа (лише бічна панель, D342); 0 і порожнє не показуємо. */
  count?: number;
}

/** Один пункт меню. Той самий компонент для нижньої панелі, бічної панелі й попапа «Ще». */
export default function NavItem({
  item,
  isActive,
  variant,
  onClick,
  isExpanded,
  count,
}: NavItemProps) {
  if (variant === "side" || variant === "popup") {
    return (
      <Link
        href={item.href}
        aria-current={isActive ? "page" : undefined}
        className={variant === "popup" ? popupItemClassName(isActive) : sideItemClassName(isActive)}
      >
        <NavIcon
          id={item.id}
          className={variant === "popup" ? "size-5 shrink-0 text-grey-text" : "size-5 shrink-0"}
        />
        <span className="min-w-0 flex-1 truncate">{item.label}</span>
        {variant === "side" && count ? <span className={sideCountClassName}>{count}</span> : null}
      </Link>
    );
  }

  const content = (
    <>
      <span className={barPillClassName(isActive)}>
        <NavIcon id={item.id} className="size-5" />
      </span>
      <span className="max-w-full truncate">{item.barLabel ?? item.label}</span>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-haspopup="dialog"
        aria-expanded={isExpanded}
        className={barItemClassName(isActive)}
      >
        {content}
      </button>
    );
  }

  return (
    <Link
      href={item.href}
      aria-current={isActive ? "page" : undefined}
      // Короткий підпис («Цех») для очей, повна назва для читалок екрана.
      aria-label={item.barLabel ? item.label : undefined}
      className={barItemClassName(isActive)}
    >
      {content}
    </Link>
  );
}
