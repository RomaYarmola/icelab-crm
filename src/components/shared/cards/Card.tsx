import { ReactNode } from "react";
import { CardTone, getCardClassName } from "./cardStyles";

interface CardProps {
  children: ReactNode;
  as?: "div" | "section" | "article" | "li";
  /** Картка клікабельна: при наведенні підсвічує рамку й піднімається тінню. */
  interactive?: boolean;
  /** `muted` для зробленого, `selected` для обраного (див. `getCardClassName`). */
  tone?: CardTone;
  className?: string;
}

/**
 * Біла картка з тонкою рамкою: елемент списку, блок зі статистикою, група полів (D311). Вигляд
 * задає `getCardClassName`, спільний з посиланнями у вигляді картки.
 */
export default function Card({
  children,
  as: Tag = "div",
  interactive = false,
  tone = "default",
  className = "",
}: CardProps) {
  return <Tag className={getCardClassName({ interactive, tone, className })}>{children}</Tag>;
}
