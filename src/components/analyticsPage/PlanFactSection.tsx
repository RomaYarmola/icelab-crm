"use client";

import type { PlanFact } from "@/server/sales-plan";
import { cn } from "@/utils/cn";
import { formatNumber } from "@/utils/formatNumber";
import type { FormAction } from "../clientsPage/clientActions";
import Card from "../shared/cards/Card";
import KpiCard from "../shared/cards/KpiCard";
import PlanFactChart from "../shared/charts/PlanFactChart";
import ProgressBar from "../shared/charts/ProgressBar";
import Tag from "../shared/chips/Tag";
import AnalyticsIcon from "../shared/icons/AnalyticsIcon";
import CalendarIcon from "../shared/icons/CalendarIcon";
import FlakeIcon from "../shared/icons/FlakeIcon";
import TickIcon from "../shared/icons/TickIcon";
import ModalButton from "../shared/modal/ModalButton";
import DataTable from "../shared/table/DataTable";
import Text from "../shared/texts/Text";
import SubTitle from "../shared/titles/SubTitle";
import { deltaOf, MONTH_NAMES, MONTH_SHORT, percentOf } from "./planFactFormat";
import SalesPlanForm from "./SalesPlanForm";

interface PlanFactSectionProps {
  data: PlanFact;
  /** Сьогодні, «2026-12-16»: поточний місяць і темп. */
  today: string;
  /** Підпис локації з шапки: «Усі локації», «Київ». */
  locationLabel: string;
  /** Збереження плану; `null`, коли план вносить не цей користувач. */
  saveAction: FormAction | null;
}

const kgText = (value: number) => `${formatNumber(Math.round(value))} кг`;
/** Число в таблиці без «кг» у кожній клітинці (D350), як у прототипі: одиниця в підписі таблиці. */
const num = (value: number) => formatNumber(Math.round(value));

function PercentTag({ value }: { value: number | null }) {
  if (value === null)
    return (
      <Text as="span" variant="muted">
        —
      </Text>
    );
  return <Tag variant={value >= 100 ? "green" : value >= 90 ? "amber" : "red"}>{`${value}%`}</Tag>;
}

function DeltaTag({ value }: { value: number | null }) {
  if (value === null)
    return (
      <Text as="span" variant="muted">
        —
      </Text>
    );
  return <Tag variant={value >= 0 ? "green" : "red"}>{`${value >= 0 ? "+" : ""}${value}%`}</Tag>;
}

function Swatch({ className }: { className: string }) {
  return (
    <span aria-hidden="true" className={cn("inline-block h-2.5 w-4 rounded-full", className)} />
  );
}

type Row = PlanFact["months"][number] & { index: number };

/**
 * План і факт продажів за рік (D322), як «Панель» аналітики в прототипі: картки року й поточного
 * місяця, графік план/факт/минулий рік і таблиця по місяцях. План вносить власник у вікні.
 */
export default function PlanFactSection({
  data,
  today,
  locationLabel,
  saveAction,
}: PlanFactSectionProps) {
  const { year } = data;
  const todayYear = Number(today.slice(0, 4));
  const currentIndex = year === todayYear ? Number(today.slice(5, 7)) - 1 : null;
  const isFuture = (index: number) =>
    year > todayYear || (currentIndex !== null && index > currentIndex);

  const hasPlan = data.months.some((month) => month.plan !== null);
  const planYear = data.months.reduce((sum, month) => sum + (month.plan ?? 0), 0);
  const factYear = data.months.reduce((sum, month) => sum + month.fact, 0);
  const lastYear = data.months.reduce((sum, month) => sum + month.lastYear, 0);
  const current = currentIndex === null ? null : data.months[currentIndex]!;
  const day = Number(today.slice(8, 10));
  const daysInMonth = new Date(Date.UTC(year, (currentIndex ?? 0) + 1, 0)).getUTCDate();
  const pace = current ? Math.round((current.fact / day) * daysInMonth) : 0;

  const done = data.months.filter((_, index) => !isFuture(index) && index !== currentIndex);
  const best = done.reduce<(typeof done)[number] | null>(
    (top, month) => (!top || month.fact > top.fact ? month : top),
    null,
  );

  const rows: Row[] = data.months.map((month, index) => ({ ...month, index }));

  return (
    // Без окремого заголовка «План і факт» (D350): картки року одразу під перемикачем, як у прототипі.
    <section aria-label={`План і факт ${year}`} className="flex flex-col gap-4">
      <ul aria-label={`План і факт ${year}`} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <li>
          <KpiCard
            icon={<AnalyticsIcon />}
            label={`Факт ${year}`}
            value={formatNumber(Math.round(factYear))}
            unit="кг"
            sub={
              hasPlan ? (
                <span className="flex flex-col gap-1.5">
                  <ProgressBar value={factYear} max={planYear} />
                  <span className="flex items-center gap-1.5">
                    <PercentTag value={percentOf(factYear, planYear)} /> від плану на рік
                  </span>
                </span>
              ) : (
                "План на рік ще не внесено"
              )
            }
          />
        </li>
        <li>
          <KpiCard
            icon={<TickIcon />}
            label={`План ${year}`}
            value={hasPlan ? formatNumber(Math.round(planYear)) : "—"}
            unit={hasPlan ? "кг" : undefined}
            sub={
              hasPlan
                ? `Лишилось ${kgText(Math.max(0, planYear - factYear))}`
                : saveAction
                  ? "Внесіть у вікні «План продажів»"
                  : "Власник ще не вніс план"
            }
          />
        </li>
        <li>
          <KpiCard
            icon={<CalendarIcon />}
            label={`Факт ${year - 1}`}
            value={formatNumber(Math.round(lastYear))}
            unit="кг"
            sub={
              <span className="flex items-center gap-1.5">
                <DeltaTag value={deltaOf(factYear, lastYear)} /> цього року
              </span>
            }
          />
        </li>
        {current ? (
          <li>
            <KpiCard
              icon={<FlakeIcon />}
              label={`${MONTH_NAMES[currentIndex!]} · до ${today.slice(8, 10)}.${today.slice(5, 7)}`}
              value={formatNumber(Math.round(current.fact))}
              unit="кг"
              sub={
                <span className="flex flex-col gap-1.5">
                  {current.plan ? <ProgressBar value={current.fact} max={current.plan} /> : null}
                  <span>
                    {current.plan ? `План ${kgText(current.plan)} · ` : ""}за темпом{" "}
                    <b>{kgText(pace)}</b>
                  </span>
                </span>
              }
            />
          </li>
        ) : null}
      </ul>

      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <SubTitle>Продажі сухого льоду</SubTitle>
            <Text variant="muted">{`${locationLabel} · кг по місяцях`}</Text>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ul
              aria-label="Позначення"
              className="flex flex-wrap gap-2 text-caption text-grey-text"
            >
              <li className="flex h-7 items-center gap-1.5 rounded-full bg-ice px-2.5">
                <Swatch className="bg-chart-plan" />
                {`План ${year}`}
              </li>
              <li className="flex h-7 items-center gap-1.5 rounded-full bg-ice px-2.5">
                <Swatch className="h-1 bg-chart-fact" />
                {`Факт ${year}`}
              </li>
              <li className="flex h-7 items-center gap-1.5 rounded-full bg-ice px-2.5">
                <Swatch className="h-1 bg-chart-last-year" />
                {`Факт ${year - 1}`}
              </li>
            </ul>
            {/* План вносять тут, поруч із його смужками на графіку (D350). */}
            {saveAction && data.plans ? (
              <ModalButton
                label="План продажів"
                title={`План продажів ${year}`}
                subtitle="Кілограми на кожен місяць для кожної локації"
                buttonVariant="outline"
                buttonSize="sm"
                size="wide"
              >
                <SalesPlanForm action={saveAction} year={year} plans={data.plans} />
              </ModalButton>
            ) : null}
          </div>
        </div>
        <div className="overflow-x-auto">
          <PlanFactChart
            label={`План і факт продажів ${year} по місяцях, кг; числа в таблиці нижче`}
            currentIndex={currentIndex}
            formatTick={(value) =>
              value >= 1000
                ? `${formatNumber(Math.round(value / 100) / 10)} т`
                : formatNumber(value)
            }
            points={data.months.map((month, index) => ({
              label: MONTH_SHORT[index]!,
              plan: month.plan,
              fact: isFuture(index) ? null : month.fact,
              lastYear: month.lastYear,
            }))}
          />
        </div>
      </Card>

      {/* Таблиця в картці з заголовком, як у прототипі (D331): без рядка року, поточний місяць
          зеленою смугою, унизу «Разом». */}
      <div className="overflow-x-auto">
        <DataTable<Row>
          label={`План і факт ${year} по місяцях`}
          heading={
            <div className="flex flex-col gap-0.5">
              <SubTitle>По місяцях, кг</SubTitle>
              {best && best.fact > 0 ? (
                <Text variant="muted">
                  {`Найкращий місяць — ${MONTH_NAMES[Number(best.month.slice(5, 7)) - 1]!.toLowerCase()}, ${kgText(best.fact)}`}
                </Text>
              ) : null}
            </div>
          }
          isRowHighlighted={(row) => row.index === currentIndex}
          totals={{
            month: "Разом",
            plan: hasPlan ? num(planYear) : "—",
            fact: num(factYear),
            percent: hasPlan ? <PercentTag value={percentOf(factYear, planYear)} /> : "—",
            lastYear: num(lastYear),
            delta: <DeltaTag value={deltaOf(factYear, lastYear)} />,
          }}
          getRowKey={(row) => row.month}
          groups={[{ key: String(year), rows }]}
          columns={[
            {
              key: "month",
              header: "Місяць",
              cell: (row) => (
                <span className="flex flex-col font-semibold">
                  {MONTH_NAMES[row.index]}
                  {row.index === currentIndex ? (
                    <Text as="span" variant="muted" className="text-small font-normal">
                      {`до ${today.slice(8, 10)}.${today.slice(5, 7)}`}
                    </Text>
                  ) : null}
                </span>
              ),
            },
            {
              key: "plan",
              header: "План",
              align: "end",
              cell: (row) => (row.plan === null ? "—" : num(row.plan)),
            },
            {
              key: "fact",
              header: `Факт ${year}`,
              align: "end",
              cell: (row) => (isFuture(row.index) ? "—" : <b>{num(row.fact)}</b>),
            },
            {
              key: "percent",
              header: "Виконання",
              align: "end",
              cell: (row) =>
                row.index === currentIndex ? (
                  <Tag variant="blue">триває</Tag>
                ) : isFuture(row.index) ? (
                  "—"
                ) : (
                  <PercentTag value={percentOf(row.fact, row.plan)} />
                ),
            },
            {
              key: "lastYear",
              header: `Факт ${year - 1}`,
              align: "end",
              cell: (row) => num(row.lastYear),
            },
            {
              key: "delta",
              header: `До ${year - 1}`,
              align: "end",
              cell: (row) =>
                row.index === currentIndex || isFuture(row.index) ? (
                  "—"
                ) : (
                  <DeltaTag value={deltaOf(row.fact, row.lastYear)} />
                ),
            },
          ]}
        />
      </div>
    </section>
  );
}
