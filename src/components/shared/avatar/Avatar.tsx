import { ReactNode } from "react";
import { cn } from "@/utils/cn";

export type AvatarTone = "blue" | "navy" | "green" | "amber" | "grey";

interface AvatarProps {
  /** Перша літера імені чи значок. */
  children: ReactNode;
  /** Колір кружечка, як мітки `Tag` (роль у «Ролі й доступ»). Типово блакитний. */
  tone?: AvatarTone;
  /** `lg`: 42 px для заголовка картки (роль), типово 36 px для рядка списку. */
  size?: "md" | "lg";
  className?: string;
}

const tones: Record<AvatarTone, string> = {
  blue: "bg-blue-soft text-blue",
  navy: "bg-navy text-white",
  green: "bg-status-packed text-status-packed-text",
  amber: "bg-status-in-production text-status-in-production-text",
  grey: "bg-ice text-grey-text",
};

/** Кружечок з літерою чи значком перед назвою (`.ava-sm`, `.rc-ic` у прототипі). */
export default function Avatar({ children, tone = "blue", size = "md", className }: AvatarProps) {
  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center rounded-full text-small font-bold",
        size === "lg" ? "size-10.5 [&>svg]:size-5" : "size-9 [&>svg]:size-4.5",
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
