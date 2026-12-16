import { ReactNode } from "react";
import { cn } from "@/utils/cn";

interface ContainerProps {
  children?: ReactNode;
  className?: string;
}

/** Поля вмісту сторінки, як у дизайні: 16 px на телефоні, 24 px з md, 32 px з xl. Вміст на всю ширину. */
export default function Container({ children, className = "" }: ContainerProps) {
  return <div className={cn("w-full px-4 md:px-6 xl:px-8", className)}>{children}</div>;
}
