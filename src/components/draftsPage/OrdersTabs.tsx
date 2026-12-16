import TabLinks from "../shared/tabs/TabLinks";

interface OrdersTabsProps {
  active: "orders" | "drafts" | "schedules";
  /** Скільки чернеток чекає підтвердження. */
  draftsCount: number;
}

/**
 * Вкладки «Замовлення», «Чернетки» (з лічильником) і «Регулярні» для власника й менеджера: головні
 * розділи екрана, тому на всю ширину й активна з градієнтом, як у дизайні (D317).
 */
export default function OrdersTabs({ active, draftsCount }: OrdersTabsProps) {
  return (
    <TabLinks
      label="Розділи замовлень"
      variant="primary"
      activeId={active}
      items={[
        { id: "orders", label: "Замовлення", href: "/orders" },
        { id: "drafts", label: "Чернетки", href: "/orders/drafts", count: draftsCount },
        { id: "schedules", label: "Регулярні", href: "/orders/schedules" },
      ]}
    />
  );
}
