import { ReactNode } from "react";
import { cn } from "@/utils/cn";
import { getCardClassName } from "./cardStyles";

interface ListPanelProps {
  /** Назва списку для екранних читалок. */
  label: string;
  children: ReactNode;
}

/**
 * Компактний список: рядки в одній білій картці, розділені тонкою лінією (D317), як `.list .lrow`
 * у прототипі. Рядки: `<li className={listPanelRowClassName}>`.
 */
export default function ListPanel({ label, children }: ListPanelProps) {
  return (
    <ul
      aria-label={label}
      className={getCardClassName({
        className: "divide-y divide-grey-border overflow-hidden p-0",
      })}
    >
      {children}
    </ul>
  );
}

/** Рядок `ListPanel`: від 64 px, відступи 20 px з боків, при наведенні тло `ice`. */
export const listPanelRowClassName = cn(
  "flex min-h-16 items-center gap-3.5 px-5 py-2.5 transition hover:bg-ice",
);
