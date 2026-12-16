import Link from "next/link";
import { PRODUCTION_PATH } from "@/constants/production";
import { addDays, formatIsoDate } from "@/utils/isoDate";
import { PRODUCTION_PARAMS } from "@/utils/productionParams";
import { dayLabel } from "@/utils/productionView";
import PeriodNav from "../shared/navigation/PeriodNav";

interface ProductionDayNavProps {
  date: string;
  today: string;
  /** Адреса екрана: за замовчуванням виробництво, ту саму навігацію використовує й «Готівка». */
  path?: string;
  /** Підпис навігації для екранних читалок. */
  label?: string;
}

const hrefFor = (path: string, date: string, today: string) =>
  date === today ? path : `${path}?${PRODUCTION_PARAMS.date}=${date}`;

/**
 * День екрана виробництва: стрілки «вчора» і «завтра» і підпис (ТЗ 6.4). За замовчуванням сьогодні;
 * день пишеться в адресу (`?date=`), тож «Назад» повертає до попереднього дня.
 */
export default function ProductionDayNav({
  date,
  today,
  path = PRODUCTION_PATH,
  label: navLabel = "День виробництва",
}: ProductionDayNavProps) {
  const label = dayLabel(date, today);
  return (
    <PeriodNav
      label={navLabel}
      title={label}
      subtitle={
        label !== formatIsoDate(date) || date !== today ? (
          <>
            {label !== formatIsoDate(date) ? <span>{formatIsoDate(date)}</span> : null}
            {date !== today ? (
              <Link
                href={path}
                className="ml-2 inline-flex min-h-11 items-center font-semibold text-blue underline underline-offset-4"
              >
                До сьогодні
              </Link>
            ) : null}
          </>
        ) : null
      }
      prevHref={hrefFor(path, addDays(date, -1), today)}
      nextHref={hrefFor(path, addDays(date, 1), today)}
      prevLabel="Попередній день"
      nextLabel="Наступний день"
    />
  );
}
