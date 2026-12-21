import { Fragment } from "react";
import type { MonthReportData } from "@/server/finance/month";
import { buildReportTable, type ReportRow, toUsdTable } from "@/server/finance/report-rows";
import { cn } from "@/utils/cn";
import { formatDateTime } from "@/utils/formatDate";
import { formatKg, formatMoney } from "@/utils/formatNumber";
import { monthTitle } from "@/utils/month";
import type { FormAction } from "../clientsPage/clientActions";
import Card from "../shared/cards/Card";
import EmptyState from "../shared/emptyState/EmptyState";
import ExportButton from "../shared/export/ExportButton";
import FinanceIcon from "../shared/icons/FinanceIcon";
import ModalButton from "../shared/modal/ModalButton";
import Notification from "../shared/notification/Notification";
import TabLinks from "../shared/tabs/TabLinks";
import Text from "../shared/texts/Text";
import FinanceTabs from "./FinanceTabs";
import { UsdRateForm } from "./MonthForms";
import MonthNav from "./MonthNav";
import ReportPhone from "./ReportPhone";

interface ReportContentProps {
  data: MonthReportData;
  currency: "uah" | "usd";
  setUsdRate: FormAction;
}

/** Суми в таблиці без копійок, щоб три колонки вміщались на телефоні; точні в Excel. */
const whole = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 0 });
const cell = (hundredths: number, sign: string) =>
  hundredths === 0 ? "—" : `${whole.format(hundredths / 100)}\u00a0${sign}`;

/**
 * Рядок статті. На телефоні назва окремим рядком над сумами (колонки вузькі), на комп'ютері назва
 * й суми в одному рядку, як у прототипі (D323).
 */
function Row({ row, sign }: { row: ReportRow; sign: string }) {
  const strong = row.kind !== "line";
  const labelClassName = cn(
    "px-1 text-left text-body",
    strong ? "font-bold text-navy" : "font-normal text-grey-text",
  );
  return (
    <tbody
      className={cn(
        "border-t border-grey-border",
        row.kind === "subtotal" && "bg-ice",
        row.kind === "result" && "bg-grey-light",
      )}
    >
      <tr className="lg:hidden">
        <th scope="rowgroup" colSpan={row.values.length + 1} className={cn(labelClassName, "pt-2")}>
          {row.label}
        </th>
      </tr>
      <tr>
        <th scope="row" className={cn(labelClassName, "hidden py-3 lg:table-cell")}>
          {row.label}
        </th>
        {[...row.values, row.total].map((value, index) => (
          <td
            key={index}
            className={cn(
              "px-1 pb-2 text-right text-body whitespace-nowrap tabular-nums text-navy lg:py-3",
              (strong || index === row.values.length) && "font-bold",
            )}
          >
            {cell(value, sign)}
          </td>
        ))}
      </tr>
    </tbody>
  );
}

/**
 * Екран «Фінрезультат → Звіт» (B15, фаза Б4): доходи, витрати й результат по містах і разом за
 * місяць, у гривнях чи доларах за курсом місяця, з вивантаженням в Excel.
 */
export default function ReportContent({ data, currency, setUsdRate }: ReportContentProps) {
  const { month, report, closedAt } = data;
  const rate = report.usdRate;
  const inUsd = currency === "usd" && rate !== null;
  /** Вибрано долари, а курсу ще немає: замість таблиці просимо внести курс (D374). */
  const needsRate = currency === "usd" && rate === null;
  const uahTable = buildReportTable(report);
  const table = inUsd ? toUsdTable(uahTable, rate) : uahTable;
  const shortage = report.columns.reduce((sum, column) => sum + column.co2.shortageGrams, 0);
  const hasCommon = report.columns.some(
    (column) => column.locationId === null && (column.income !== 0 || column.costs !== 0),
  );

  return (
    <div className="flex flex-col gap-5">
      <FinanceTabs active="report" />
      {/* Місяць ліворуч і валюта праворуч в одному рядку, як у прототипі (D332). */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <MonthNav path="/finance/report" month={month} currentMonth={data.currentMonth} />
        <TabLinks
          label="Валюта"
          activeId={currency}
          items={[
            { id: "uah", label: "Гривні", href: `/finance/report?month=${month}` },
            { id: "usd", label: "Долари", href: `/finance/report?month=${month}&currency=usd` },
          ]}
        />
      </div>

      {closedAt ? (
        <Notification variant="success">
          Місяць закрито {formatDateTime(new Date(closedAt))}: цифри зафіксовано.
        </Notification>
      ) : (
        <Notification>Місяць не закрито: цифри змінюються разом із даними.</Notification>
      )}
      {shortage > 0 ? (
        <Notification variant="warning">
          Не вистачило {formatKg(shortage / 1000)} CO2: пораховано за останньою ціною.
        </Notification>
      ) : null}

      {needsRate ? (
        <EmptyState
          icon={<FinanceIcon />}
          title={`${monthTitle(month)}: курс долара не внесено`}
          description="Внесіть курс, і звіт порахується в доларах."
          action={
            <ModalButton label="Внести курс" title="Курс долара" fullWidth>
              <UsdRateForm key={month} action={setUsdRate} month={month} rate={null} />
            </ModalButton>
          }
        />
      ) : (
        <>
          <Text variant="muted">
            {rate === null
              ? "Курс долара за цей місяць не внесено (вкладка «Місяць»)."
              : `Курс долара: ${formatMoney(rate)}.`}
          </Text>

          {/* На телефоні картки з перемикачем локації (D350), від 768 px таблиця. */}
          <div className="md:hidden">
            <ReportPhone table={table} sign={inUsd ? "$" : "₴"} />
          </div>

          {/* Таблиця в білій картці з рядками-заголовками «Доходи» й «Витрати» (D332). */}
          <Card className="overflow-x-auto px-4 py-2 max-md:hidden">
            <table className="w-full table-fixed border-collapse">
              <caption className="sr-only">
                Фінансовий результат, {inUsd ? "долари" : "гривні"}
              </caption>
              <thead>
                <tr>
                  <th
                    scope="col"
                    className="hidden px-1 py-2.5 text-left text-small font-medium text-grey-muted lg:table-cell"
                  >
                    Стаття
                  </th>
                  {[...table.cities, "Разом"].map((name) => (
                    <th
                      key={name}
                      scope="col"
                      className="px-1 py-2.5 text-right text-small font-medium text-grey-muted"
                    >
                      {name}
                    </th>
                  ))}
                </tr>
              </thead>
              {table.rows.map((row, index) => {
                const section = row.key.startsWith("income-")
                  ? "Доходи"
                  : row.key.startsWith("costs-")
                    ? "Витрати"
                    : null;
                const isFirst =
                  section !== null &&
                  table.rows[index - 1]?.key.split("-")[0] !== row.key.split("-")[0];
                return (
                  <Fragment key={row.key}>
                    {isFirst ? (
                      <tbody className="border-t border-grey-border bg-ice">
                        {/* На телефоні колонки «Стаття» немає: заголовок на одну колонку вужчий, інакше
                        таблиця отримує зайву порожню колонку й суми зсуваються ліворуч (D340). */}
                        <tr className="lg:hidden">
                          <th
                            scope="rowgroup"
                            colSpan={table.cities.length + 1}
                            className="px-1 py-2 text-left text-small font-bold text-navy"
                          >
                            {section}
                          </th>
                        </tr>
                        <tr className="hidden lg:table-row">
                          <th
                            scope="rowgroup"
                            colSpan={table.cities.length + 2}
                            className="px-1 py-2 text-left text-small font-bold text-navy"
                          >
                            {section}
                          </th>
                        </tr>
                      </tbody>
                    ) : null}
                    <Row row={row} sign={inUsd ? "$" : "₴"} />
                  </Fragment>
                );
              })}
            </table>
          </Card>
          {hasCommon ? (
            <Text variant="muted">Спільні витрати й доходи є лише в колонці «Разом».</Text>
          ) : null}
        </>
      )}

      <ExportButton
        placement="header"
        list="finance-report"
        hint="Той самий звіт за цей місяць, із копійками."
      />
    </div>
  );
}
