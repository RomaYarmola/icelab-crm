import { describePeriod, type PriceGroup } from "@/utils/priceView";
import { formatPricePerKg } from "@/utils/formatNumber";
import Text from "../shared/texts/Text";
import Timeline, { type TimelineItem } from "../shared/timeline/Timeline";
import SubTitle from "../shared/titles/SubTitle";

interface PriceHistoryProps {
  groups: PriceGroup<{
    id: string;
    pricePerKg: string;
    validFrom: string;
    validTo: string | null;
  }>[];
  /** Сьогоднішня дата `YYYY-MM-DD`: від неї залежить, що діє, а що ще ні. */
  today: string;
}

/** Ціна, що діє сьогодні, поточна; майбутня ще попереду; решта в минулому. */
function priceState(
  row: { validFrom: string; validTo: string | null },
  today: string,
): TimelineItem["state"] {
  if (row.validFrom > today) return "todo";
  if (row.validTo === null || row.validTo >= today) return "now";
  return "done";
}

/** Історія цін за типами льоду: у кожній групі від новішої до старішої, з періодом дії. */
export default function PriceHistory({ groups, today }: PriceHistoryProps) {
  if (groups.length === 0) return <Text variant="muted">Цін ще немає.</Text>;

  return (
    <div className="flex flex-col gap-4">
      {groups.map((group) => (
        <section key={group.key} aria-label={group.title} className="flex flex-col gap-2">
          <SubTitle>{group.title}</SubTitle>
          <Timeline
            items={group.rows.map((row) => ({
              id: row.id,
              title: formatPricePerKg(row.pricePerKg),
              meta: describePeriod(row, today),
              state: priceState(row, today),
            }))}
          />
        </section>
      ))}
    </div>
  );
}
