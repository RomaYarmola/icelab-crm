import type { CashDaySummary } from "@/server/cash";
import { formatMoney, formatPrice } from "@/utils/formatNumber";
import { parseDecimal } from "@/utils/orderMath";
import KpiCard from "../shared/cards/KpiCard";
import CashIcon from "../shared/icons/CashIcon";
import KpiGrid from "../shared/cards/KpiGrid";

interface CashSummaryProps {
  summary: CashDaySummary;
}

const money = (value: string) => formatMoney(parseDecimal(value));

/**
 * Каса за день (ТЗ 6.6), як у прототипі (D327): «мало надійти» головною карткою, «внесено» з
 * підписом, скільки прийнято саме цього дня й хто приймав, і «різниця» червоним, коли не все здали.
 * Суми загальні, без цін за кг.
 */
export default function CashSummary({ summary }: CashSummaryProps) {
  // Різниця на сервері невід'ємна (мало надійти мінус внесено): недостачу показуємо з мінусом.
  const shortage = parseDecimal(summary.differenceSum);
  const received = `прийнято цього дня: ${money(summary.receivedOnDaySum)}${
    summary.byReceiver.length > 0
      ? ` (${summary.byReceiver.map((item) => `${item.name}: ${money(item.sumReceived)}`).join(", ")})`
      : ""
  }`;
  return (
    <KpiGrid label="Каса за день">
      <KpiCard
        accent
        mark={<CashIcon />}
        label="Мало надійти"
        value={formatPrice(summary.expectedSum)}
        unit="₴"
      />
      <KpiCard label="Внесено" value={formatPrice(summary.enteredSum)} unit="₴" sub={received} />
      <KpiCard
        label="Різниця"
        value={shortage > 0 ? `− ${formatPrice(shortage)}` : "0"}
        unit="₴"
        tone={shortage > 0 ? "danger" : "default"}
        sub={shortage > 0 ? "ще не здали" : "усе здано"}
      />
    </KpiGrid>
  );
}
