import { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/utils/cn";
import LoaderIcon from "../icons/LoaderIcon";
import { getIconButtonClassName, type IconButtonVariant } from "./buttonStyles";

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className"> {
  /** Підпис для екранних читалок. Кнопка без тексту без нього незрозуміла. */
  label: string;
  children: ReactNode;
  /**
   * `plain`: без рамки (типово), `outline`: з рамкою, `soft`: світле тло (закрити вікно), `fill`:
   * головна дія рядка.
   */
  variant?: IconButtonVariant;
  /** `md`: 44 px, `sm`: 36 px з невидимою зоною натискання 44 px. */
  size?: "md" | "sm";
  /** Дія виконується: замість іконки коліщатко, натиснути вдруге не можна. */
  isLoading?: boolean;
  className?: string;
}

/** Кругла кнопка з іконкою (зона натискання не менша за 44 px). */
export default function IconButton({
  label,
  children,
  type = "button",
  variant = "plain",
  size = "md",
  isLoading = false,
  disabled,
  className = "",
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      disabled={disabled || isLoading}
      aria-busy={isLoading || undefined}
      className={cn(getIconButtonClassName({ variant, size }), className)}
      {...rest}
    >
      {isLoading ? <LoaderIcon className="size-5" /> : children}
    </button>
  );
}
