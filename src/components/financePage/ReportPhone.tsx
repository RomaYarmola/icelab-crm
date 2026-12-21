"use client";

import { useState } from "react";
import type { ReportRow, ReportTable } from "@/server/finance/report-rows";
import { cn } from "@/utils/cn";
import Card from "../shared/cards/Card";
import KpiCard from "../shared/cards/KpiCard";
import SegmentedControl from "../shared/chips/SegmentedControl";
import SubTitle from "../shared/titles/SubTitle";

const ALL = "all";
const whole = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 0 });

/**
 * Звіт на телефоні (D350), як у прототипі: перемикач «Разом / Київ / Львів», доходи й витрати
 * окремими картками з однією сумою в рядку, унизу результат. «Разом» включає спільні статті.
 */
export default function ReportPhone({ table, sign }: { table: ReportTable; sign: string }) {
  const [scope, setScope] = useState(ALL);
  const cityIndex = table.cities.indexOf(scope);
  const amount = (row: ReportRow) => (cityIndex < 0 ? row.total : row.values[cityIndex]!);
  const money = (hundredths: number) => `${whole.format(hundredths / 100)} ${sign}`;
  const visible = (row: ReportRow) =>
    (row.kind !== "line" && row.kind !== "group") || amount(row) !== 0;
  const section = (prefix: "income" | "costs", title: string) => (
    <Card as="section" className="flex flex-col gap-2">
      <SubTitle>{title}</SubTitle>
      <ul className="flex flex-col">
        {table.rows
          .filter((row) => row.key === prefix || row.key.startsWith(`${prefix}-`))
          .filter(visible)
          .map((row) => (
            <li
              key={row.key}
              className={cn(
                "flex items-baseline justify-between gap-3 border-t border-grey-border py-2.5 first:border-t-0",
                row.kind === "line" ? "text-grey-text" : "font-bold text-navy",
              )}
            >
              <span className="min-w-0">{row.label}</span>
              <b className="shrink-0 text-navy tabular-nums">{money(amount(row))}</b>
            </li>
          ))}
      </ul>
    </Card>
  );
  const result = table.rows.find((row) => row.kind === "result");
  return (
    <div className="flex flex-col gap-3">
      <SegmentedControl
        label="Локація"
        variant="soft"
        fullWidth
        value={scope}
        onChange={setScope}
        options={[
          { value: ALL, label: "Разом" },
          ...table.cities.map((city) => ({ value: city, label: city })),
        ]}
      />
      {section("income", "Доходи")}
      {section("costs", "Витрати")}
      {result ? (
        <KpiCard
          accent
          label={`Результат · ${cityIndex < 0 ? "усі локації" : scope}`}
          value={money(amount(result))}
        />
      ) : null}
    </div>
  );
}
