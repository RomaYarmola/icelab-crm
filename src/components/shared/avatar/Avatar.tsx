import { ReactNode } from "react";
import { cn } from "@/utils/cn";

interface AvatarProps {
  /** Перша літера імені чи значок. */
  children: ReactNode;
  className?: string;
}

/** Кружечок з літерою чи значком перед назвою (`.ava-sm` у прототипі): рядок списку, картка боргу. */
export default function Avatar({ children, className }: AvatarProps) {
  return (
    <span
      className={cn(
        "grid size-9 shrink-0 place-items-center rounded-full bg-blue-soft text-small font-bold text-blue",
        className,
      )}
    >
      {children}
    </span>
  );
}
