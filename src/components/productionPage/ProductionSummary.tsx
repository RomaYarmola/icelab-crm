import type { ProductionSummary as Summary } from "@/server/production-rules";
import { formatKgPlain } from "@/utils/productionView";
import KpiCard from "../shared/cards/KpiCard";
import KpiGrid from "../shared/cards/KpiGrid";
import Text from "../shared/texts/Text";

interface ProductionSummaryProps {
  summary: Summary;
}

/**
 * Підсумок дня (D63) невисокими плитками (D387): «Разом за день» з часткою запакованого і плитка на кожен вид льоду «16 мм · план». Це додаток від нас, у ТЗ його немає;
 * грошей тут немає.
 */
export default function ProductionSummary({ summary }: ProductionSummaryProps) {
  // Замовлення без виду льоду не мають кг: лишається сам лічильник (D63).
  if (summary.byIce.length === 0) {
    return summary.notPacked > 0 ? (
      <Text variant="muted">Ще не запаковано: {summary.notPacked}</Text>
    ) : null;
  }
  const planned = summary.byIce.reduce((sum, ice) => sum + ice.kgPlanned, 0);
  const left = summary.byIce.reduce((sum, ice) => sum + ice.kgLeft, 0);
  const packed = Math.max(planned - left, 0);
  const percent = planned > 0 ? Math.round((packed / planned) * 100) : 0;
  return (
    <KpiGrid label="Підсумок дня" isCompact>
      <KpiCard
        accent
        isCompact
        label="Разом за день"
        value={formatKgPlain(planned)}
        unit="кг"
        sub={`запаковано ${percent}%`}
      />
      {summary.byIce.map((ice) => (
        <KpiCard
          key={ice.iceTypeId ?? "none"}
          isCompact
          label={`${ice.iceTypeName} · ${ice.orders} замовл.`}
          value={formatKgPlain(ice.kgPlanned)}
          unit="кг"
          sub={`лишилось ${formatKgPlain(ice.kgLeft)} кг`}
        />
      ))}
    </KpiGrid>
  );
}
