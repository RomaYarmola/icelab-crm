import type { ReactNode } from "react";
import type { Analytics, SliceRow } from "@/server/analytics";
import { cn } from "@/utils/cn";
import { formatNumber } from "@/utils/formatNumber";
import { getInitial } from "@/utils/initials";
import Avatar from "../shared/avatar/Avatar";
import Card from "../shared/cards/Card";
import ProgressBar from "../shared/charts/ProgressBar";
import Text from "../shared/texts/Text";
import SubTitle from "../shared/titles/SubTitle";

/** Кольори частин смужки типів льоду, як у прототипі: від темного до світлого. */
const ICE_TONES = ["bg-navy", "bg-blue", "bg-blue-light", "bg-blue-tint"] as const;

const kg = (value: number) => `${formatNumber(Math.round(value))} кг`;
const share = (value: number, total: number) => (total > 0 ? Math.round((value / total) * 100) : 0);

function Panel({
  title,
  caption,
  children,
}: {
  title: string;
  caption: string;
  children: ReactNode;
}) {
  return (
    <Card as="section" className="flex flex-col gap-4">
      <div className="flex flex-col gap-0.5">
        <SubTitle>{title}</SubTitle>
        <Text variant="muted">{caption}</Text>
      </div>
      {children}
    </Card>
  );
}

/** Рядок картки з кружечком, назвою, кг і смужкою частки від найбільшого. */
function BarRows({ rows, avatar }: { rows: SliceRow[]; avatar: (row: SliceRow) => string }) {
  const max = Math.max(0, ...rows.map((row) => row.kg));
  return (
    <ul className="flex flex-col gap-4">
      {rows.map((row) => (
        <li key={row.key} className="flex items-center gap-3">
          <Avatar>{avatar(row)}</Avatar>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-3">
              <Text as="span" className="truncate font-semibold">
                {row.label}
              </Text>
              <b className="shrink-0 text-navy tabular-nums">{kg(row.kg)}</b>
            </div>
            <ProgressBar value={row.kg} max={max} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/**
 * Три картки внизу панелі (D350), як у прототипі: частка типів льоду, продажі менеджерів і
 * локацій за період. План по локаціях не вносять, тож «Локації» показують факт і частку (питання 6
 * аудиту); «/ план» з'явиться разом із планом по локації.
 */
export default function AnalyticsBreakdown({ data }: { data: Analytics }) {
  const iceTotal = data.byIceType.reduce((sum, row) => sum + row.kg, 0);
  const ice = [...data.byIceType].sort((a, b) => b.kg - a.kg);
  return (
    <div className="grid gap-3 lg:grid-cols-3">
      <Panel title="Типи льоду" caption="частка в кілограмах за період">
        {ice.length === 0 ? (
          <Text variant="muted">Продажів за період немає.</Text>
        ) : (
          <>
            <span
              aria-hidden="true"
              className="flex h-3 overflow-hidden rounded-full bg-grey-light"
            >
              {ice.map((row, index) => (
                <span
                  key={row.key}
                  className={ICE_TONES[Math.min(index, ICE_TONES.length - 1)]}
                  style={{ width: `${share(row.kg, iceTotal)}%` }}
                />
              ))}
            </span>
            <ul className="flex flex-col gap-2.5">
              {ice.map((row, index) => (
                <li key={row.key} className="flex items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "size-2.5 shrink-0 rounded-full",
                      ICE_TONES[Math.min(index, ICE_TONES.length - 1)],
                    )}
                  />
                  <Text as="span" className="min-w-0 flex-1 truncate font-semibold">
                    {row.label}
                  </Text>
                  <Text as="span" variant="muted" className="tabular-nums">
                    {kg(row.kg)}
                  </Text>
                  <b className="w-10 text-right text-navy tabular-nums">
                    {share(row.kg, iceTotal)}%
                  </b>
                </li>
              ))}
            </ul>
          </>
        )}
      </Panel>
      <Panel title={data.ownOnly ? "Мій результат" : "Менеджери"} caption="продано за період">
        {data.byManager.length === 0 ? (
          <Text variant="muted">Продажів за період немає.</Text>
        ) : (
          <BarRows
            rows={[...data.byManager].sort((a, b) => b.kg - a.kg)}
            avatar={(row) => getInitial(row.label)}
          />
        )}
      </Panel>
      <Panel title="Локації" caption="продано за період">
        {data.byLocation.length === 0 ? (
          <Text variant="muted">Продажів за період немає.</Text>
        ) : (
          <BarRows
            rows={[...data.byLocation].sort((a, b) => b.kg - a.kg)}
            avatar={(row) => getInitial(row.label)}
          />
        )}
      </Panel>
    </div>
  );
}
