import { ReactNode } from "react";
import { cn } from "@/utils/cn";

type TextVariant = "body" | "muted" | "lead" | "label" | "caption" | "small" | "error" | "kpi";

interface TextProps {
  children: ReactNode;
  variant?: TextVariant;
  as?: "p" | "span" | "div";
  className?: string;
  id?: string;
}

const variants: Record<TextVariant, string> = {
  body: "text-body text-navy",
  muted: "text-body text-grey-text",
  lead: "text-lead text-navy",
  label: "text-body font-semibold text-navy",
  // Другорядне: пояснення під заголовком, дата, сума дрібно.
  caption: "text-caption text-grey-text",
  // Найдрібніше: підписи, коди, лічильники (третинний колір).
  small: "text-small text-grey-muted",
  error: "text-body text-red-error",
  kpi: "text-kpi text-navy",
};

/** Текст. Розміри й кольори лише з токенів (шкала D310: 15 / 14 / 13 / 12 px). */
export default function Text({
  children,
  variant = "body",
  as: Tag = "p",
  className = "",
  id,
}: TextProps) {
  return (
    <Tag id={id} className={cn(variants[variant], className)}>
      {children}
    </Tag>
  );
}
