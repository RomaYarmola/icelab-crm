import TabLinks from "../shared/tabs/TabLinks";

export type FinanceTab = "report" | "expenses" | "fixed" | "co2" | "month";

/** Вкладки «Фінрезультату»: звіт, змінні й постійні витрати (D373), сировина CO2 і місяць. */
export default function FinanceTabs({ active }: { active: FinanceTab }) {
  return (
    <TabLinks
      label="Розділ фінрезультату"
      activeId={active}
      items={[
        { id: "report", label: "Звіт", href: "/finance/report" },
        { id: "expenses", label: "Змінні витрати", href: "/finance/expenses" },
        { id: "fixed", label: "Постійні витрати", href: "/finance/fixed" },
        { id: "co2", label: "Сировина CO2", href: "/finance/co2" },
        { id: "month", label: "Місяць", href: "/finance/month" },
      ]}
    />
  );
}
