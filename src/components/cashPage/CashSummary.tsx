import type { CashDaySummary } from "@/server/cash";
import { formatMoney } from "@/utils/formatNumber";
import { parseDecimal } from "@/utils/orderMath";
import Text from "../shared/texts/Text";
import SubTitle from "../shared/titles/SubTitle";
import KpiCard from "../shared/cards/KpiCard";
import KpiGrid from "../shared/cards/KpiGrid";

interface CashSummaryProps {
  summary: CashDaySummary;
}

const money = (value: string) => formatMoney(parseDecimal(value));

/**
 * Каса за день (ТЗ 6.6): «мало надійти», «внесено», «різниця» по готівкових замовленнях дня і, окремо,
 * скільки прийнято саме цього дня та хто приймав. Суми загальні, без цін за кг.
 */
export default function CashSummary({ summary }: CashSummaryProps) {
  return (
    <section aria-labelledby="cash-summary" className="flex flex-col gap-3">
      <SubTitle id="cash-summary">Каса за день</SubTitle>
      <KpiGrid>
        <KpiCard accent label="Мало надійти" value={money(summary.expectedSum)} />
        <KpiCard label="Внесено" value={money(summary.enteredSum)} />
        <KpiCard label="Різниця" value={money(summary.differenceSum)} />
      </KpiGrid>
      <Text variant="muted">
        Прийнято цього дня: {money(summary.receivedOnDaySum)}
        {summary.byReceiver.length > 0
          ? ` (${summary.byReceiver
              .map((item) => `${item.name}: ${money(item.sumReceived)}`)
              .join(", ")})`
          : ""}
      </Text>
    </section>
  );
}
