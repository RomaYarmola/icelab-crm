import { shiftMonth } from "@/utils/month";
import PeriodNav from "../shared/navigation/PeriodNav";
import { monthTitle } from "@/utils/month";

interface MonthNavProps {
  /** Адреса сторінки без параметрів. */
  path: string;
  month: string;
  currentMonth: string;
}

/** Перехід між місяцями: назад завжди, вперед лише до поточного. */
export default function MonthNav({ path, month, currentMonth }: MonthNavProps) {
  return (
    <PeriodNav
      label="Місяць"
      title={monthTitle(month)}
      subtitle={month === currentMonth ? "поточний" : undefined}
      prevHref={`${path}?month=${shiftMonth(month, -1)}`}
      nextHref={month < currentMonth ? `${path}?month=${shiftMonth(month, 1)}` : undefined}
      prevLabel="Попередній місяць"
      nextLabel="Наступний місяць"
    />
  );
}
