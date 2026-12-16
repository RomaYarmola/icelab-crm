import { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/utils/cn";
import { getIconButtonClassName } from "./buttonStyles";

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className"> {
  /** Підпис для екранних читалок. Кнопка без тексту без нього незрозуміла. */
  label: string;
  children: ReactNode;
  /** `plain`: без рамки (типово), `outline`: з рамкою, `soft`: світле тло (закрити вікно). */
  variant?: "plain" | "outline" | "soft";
  /** `md`: 44 px, `sm`: 36 px з невидимою зоною натискання 44 px. */
  size?: "md" | "sm";
  className?: string;
}

/** Кругла кнопка з іконкою (зона натискання не менша за 44 px). */
export default function IconButton({
  label,
  children,
  type = "button",
  variant = "plain",
  size = "md",
  className = "",
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      className={cn(getIconButtonClassName({ variant, size }), className)}
      {...rest}
    >
      {children}
    </button>
  );
}
