import type { OrderListSummary } from "@/server/orders";
import { formatNumber } from "@/utils/formatNumber";
import { type OrderListFilters } from "@/utils/orderListParams";
import { pluralUk } from "@/utils/plural";
import KpiCard from "../shared/cards/KpiCard";
import KpiGrid from "../shared/cards/KpiGrid";
import Tag from "../shared/chips/Tag";

const PERIOD_LABELS: Record<OrderListFilters["day"], string> = {
  yesterday: "Вчора",
  today: "Сьогодні",
  tomorrow: "Завтра",
  week: "За тиждень",
  range: "За період",
};

/**
 * Ряд карток над списком замовлень (D324), як у прототипі: лід за обраний період з видами льоду,
 * кількість замовлень, що ще не виготовлено, і скільки клієнтів. Рахується за тими самими
 * фільтрами, що й список.
 */
export default function OrdersSummary({
  summary,
  day,
}: {
  summary: OrderListSummary;
  day: OrderListFilters["day"];
}) {
  return (
    <KpiGrid label="Підсумок за період">
      <KpiCard
        accent
        label={`${PERIOD_LABELS[day]} · лід`}
        value={formatNumber(summary.kg)}
        unit="кг"
      >
        {summary.byIceType.map((type) => (
          <Tag key={type.name} variant="glass">
            {type.name} · {formatNumber(type.kg)}
          </Tag>
        ))}
      </KpiCard>
      <KpiCard
        label="Замовлень"
        value={formatNumber(summary.orders)}
        sub={
          summary.cancelled > 0
            ? `${summary.cancelled} ${pluralUk(summary.cancelled, ["скасоване", "скасовані", "скасованих"])}`
            : "без скасованих"
        }
      />
      <KpiCard
        label="Не виготовлено"
        value={formatNumber(summary.kgToProduce)}
        unit="кг"
        sub={`${summary.inQueue} у черзі цеху`}
      />
      <KpiCard
        isOptional
        label="Клієнтів"
        value={formatNumber(summary.clients)}
        sub="з замовленнями"
      />
    </KpiGrid>
  );
}
