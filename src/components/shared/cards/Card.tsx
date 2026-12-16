import { ReactNode } from "react";
import { cn } from "@/utils/cn";

interface CardProps {
  children: ReactNode;
  as?: "div" | "section" | "article" | "li";
  /** Картка клікабельна: при наведенні підсвічує рамку й піднімається тінню. */
  interactive?: boolean;
  className?: string;
}

/** Біла картка з тонкою рамкою: елемент списку, блок зі статистикою, група полів (D311). */
export default function Card({
  children,
  as: Tag = "div",
  interactive = false,
  className = "",
}: CardProps) {
  return (
    <Tag
      className={cn(
        "min-w-0 rounded-card border border-grey-border bg-white px-4.5 py-4",
        interactive && "cursor-pointer transition hover:border-blue-light hover:shadow-card-hover",
        className,
      )}
    >
      {children}
    </Tag>
  );
}
