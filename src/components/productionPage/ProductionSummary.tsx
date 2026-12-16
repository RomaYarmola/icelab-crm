import type { ProductionSummary as Summary } from "@/server/production-rules";
import { formatKgPlain } from "@/utils/productionView";
import KpiCard from "../shared/cards/KpiCard";
import KpiGrid from "../shared/cards/KpiGrid";
import ProgressBar from "../shared/charts/ProgressBar";
import Text from "../shared/texts/Text";

interface ProductionSummaryProps {
  summary: Summary;
}

/**
 * Підсумок дня (D63), як у прототипі (D325): головна картка «Разом за день» зі смужкою, скільки
 * вже запаковано, і картка на кожен вид льоду «16 мм · план». Це додаток від нас, у ТЗ його немає;
 * грошей тут немає.
 */
export default function ProductionSummary({ summary }: ProductionSummaryProps) {
  // Замовлення без виду льоду не мають кг: лишається сам лічильник (D63).
  if (summary.byIce.length === 0) {
    return summary.notStarted > 0 ? (
      <Text variant="muted">Ще не розпочато: {summary.notStarted}</Text>
    ) : null;
  }
  const planned = summary.byIce.reduce((sum, ice) => sum + ice.kgPlanned, 0);
  const left = summary.byIce.reduce((sum, ice) => sum + ice.kgLeft, 0);
  const packed = Math.max(planned - left, 0);
  const percent = planned > 0 ? Math.round((packed / planned) * 100) : 0;
  return (
    <KpiGrid label="Підсумок дня">
      <KpiCard
        accent
        label="Разом за день"
        value={formatKgPlain(planned)}
        unit="кг"
        sub={`запаковано ${formatKgPlain(packed)} кг · ${percent}%${summary.notStarted > 0 ? ` · ще не розпочато: ${summary.notStarted}` : ""}`}
      >
        <span className="w-full">
          <ProgressBar value={packed} max={planned} tone="onDark" />
        </span>
      </KpiCard>
      {summary.byIce.map((ice) => (
        <KpiCard
          key={ice.iceTypeId ?? "none"}
          label={`${ice.iceTypeName} · план`}
          value={formatKgPlain(ice.kgPlanned)}
          unit="кг"
          sub={`ще не запаковано ${formatKgPlain(ice.kgLeft)} кг · ${ice.orders} замовл.`}
        />
      ))}
    </KpiGrid>
  );
}
