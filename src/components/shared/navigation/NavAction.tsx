import { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/utils/cn";
import TickIcon from "../icons/TickIcon";
import { popupItemClassName, sideItemClassName } from "./navItemStyles";

interface NavActionProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className"> {
  children: ReactNode;
  /** Значок перед підписом (необов'язковий: у списку вибору його немає). */
  icon?: ReactNode;
  /** `popup`: пункт списку в попапі, `side`: у темній бічній панелі комп'ютера. */
  variant?: "popup" | "side";
  /** Вибраний пункт: м'яке синє тло, напівжирний підпис. */
  isActive?: boolean;
  /** Показати галочку справа (вибране значення в списку). Разом з `isActive`. */
  isChecked?: boolean;
  className?: string;
}

/**
 * Пункт списку в меню чи попапі, що виконує дію або вибирає значення: «Вийти», локація, значення
 * поля. Виглядає як пункт меню (`navItemStyles`), але це кнопка.
 */
export default function NavAction({
  children,
  icon,
  variant = "popup",
  isActive = false,
  isChecked,
  type = "button",
  className,
  ...rest
}: NavActionProps) {
  const itemClassName =
    variant === "popup" ? popupItemClassName(isActive) : sideItemClassName(isActive);

  return (
    <button type={type} className={cn(itemClassName, className)} {...rest}>
      {icon ? <span className="shrink-0 text-grey-text">{icon}</span> : null}
      <span className="min-w-0 flex-1">{children}</span>
      {isChecked !== undefined ? (
        <TickIcon
          className={cn("size-4.5 shrink-0 text-blue transition", !isChecked && "opacity-0")}
        />
      ) : null}
    </button>
  );
}
