import Link from "next/link";
import { ReactNode } from "react";
import { cn } from "@/utils/cn";
import { getIconButtonClassName } from "../buttons/buttonStyles";
import ChevronIcon from "../icons/ChevronIcon";

interface PeriodNavProps {
  /** Підпис навігації для екранних читалок: «Місяць», «День виробництва». */
  label: string;
  title: ReactNode;
  /** Дрібніше під назвою: дата, «До сьогодні». */
  subtitle?: ReactNode;
  prevHref: string;
  /** Без адреси стрілка вперед неактивна (майбутнього періоду немає). */
  nextHref?: string;
  prevLabel: string;
  nextLabel: string;
  className?: string;
}

/**
 * Перехід між періодами (D313): стрілки назад і вперед, між ними назва періоду. Місяць у
 * фінансах, день на виробництві, у готівці й накладних. Період пишеться в адресу, тож «Назад» у
 * браузері працює. Компактно ліворуч, як «‹ Сьогодні, 13 грудня ›» у прототипі (D323); дрібний
 * підпис («До сьогодні», «поточний») поруч.
 */
export default function PeriodNav({
  label,
  title,
  subtitle,
  prevHref,
  nextHref,
  prevLabel,
  nextLabel,
  className,
}: PeriodNavProps) {
  const arrowClassName = getIconButtonClassName({ variant: "outline" });
  return (
    <nav
      aria-label={label}
      className={cn("flex flex-wrap items-center gap-x-3 gap-y-1", className)}
    >
      <div className="flex items-center gap-2">
        <Link href={prevHref} className={arrowClassName} aria-label={prevLabel}>
          <ChevronIcon className="size-5 rotate-90" />
        </Link>
        <p className="min-w-0 px-1 text-h3 text-navy">{title}</p>
        {nextHref ? (
          <Link href={nextHref} className={arrowClassName} aria-label={nextLabel}>
            <ChevronIcon className="size-5 -rotate-90" />
          </Link>
        ) : (
          <span aria-hidden="true" className={cn(arrowClassName, "opacity-40")}>
            <ChevronIcon className="size-5 -rotate-90" />
          </span>
        )}
      </div>
      {subtitle ? <div className="text-small text-grey-muted">{subtitle}</div> : null}
    </nav>
  );
}
