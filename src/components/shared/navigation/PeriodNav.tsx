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
 * Перехід між періодами (D313): стрілки назад і вперед, посередині назва періоду. Місяць у
 * фінансах, день на виробництві й у готівці. Період пишеться в адресу, тож «Назад» у браузері працює.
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
    <nav aria-label={label} className={cn("flex items-center justify-between gap-3", className)}>
      <Link href={prevHref} className={arrowClassName} aria-label={prevLabel}>
        <ChevronIcon className="size-5 rotate-90" />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col items-center text-center">
        <p className="text-h2 text-navy">{title}</p>
        {subtitle ? <div className="text-small text-grey-muted">{subtitle}</div> : null}
      </div>
      {nextHref ? (
        <Link href={nextHref} className={arrowClassName} aria-label={nextLabel}>
          <ChevronIcon className="size-5 -rotate-90" />
        </Link>
      ) : (
        <span aria-hidden="true" className={cn(arrowClassName, "opacity-40")}>
          <ChevronIcon className="size-5 -rotate-90" />
        </span>
      )}
    </nav>
  );
}
