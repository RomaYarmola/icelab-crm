import type { ProductionSummary as Summary } from "@/server/production-rules";
import { pluralUk } from "@/utils/plural";
import { formatKgPlain } from "@/utils/productionView";
import KpiCard from "../shared/cards/KpiCard";
import KpiGrid from "../shared/cards/KpiGrid";
import Text from "../shared/texts/Text";

interface ProductionSummaryProps {
  summary: Summary;
}

/**
 * Підсумок дня: скільки кг якого льоду виготовити, скільки з них ще не запаковано і скільки
 * замовлень не розпочато (D63). Це додаток від нас, у ТЗ його немає; грошей тут немає.
 */
export default function ProductionSummary({ summary }: ProductionSummaryProps) {
  if (summary.byIce.length === 0 && summary.notStarted === 0) return null;
  return (
    <section aria-label="Підсумок за типами льоду" className="flex flex-col gap-3">
      {summary.byIce.length > 0 ? (
        <KpiGrid>
          {summary.byIce.map((ice) => (
            <KpiCard
              key={ice.iceTypeId ?? "none"}
              label={ice.iceTypeName}
              value={formatKgPlain(ice.kgPlanned)}
              unit="кг"
              sub={`ще не запаковано ${formatKgPlain(ice.kgLeft)} кг, ${ice.orders} ${pluralUk(ice.orders, ["замовлення", "замовлення", "замовлень"])}`}
            />
          ))}
        </KpiGrid>
      ) : null}
      {summary.notStarted > 0 ? (
        <Text variant="muted">Ще не розпочато: {summary.notStarted}</Text>
      ) : null}
    </section>
  );
}
