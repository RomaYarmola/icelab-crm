import TabLinks from "../shared/tabs/TabLinks";

interface OrdersTabsProps {
  active: "orders" | "drafts" | "schedules";
  /** Скільки чернеток чекає підтвердження. */
  draftsCount: number;
  /** Скільки замовлень за обраний період (лише на самій вкладці «Замовлення»). */
  ordersCount?: number;
}

/**
 * Вкладки «Замовлення», «Чернетки» (з лічильником) і «Регулярні» для власника й менеджера: головні
 * розділи екрана, тому активна з градієнтом, як у дизайні (D317, D324).
 */
export default function OrdersTabs({ active, draftsCount, ordersCount }: OrdersTabsProps) {
  return (
    <TabLinks
      label="Розділи замовлень"
      variant="primary"
      activeId={active}
      items={[
        { id: "orders", label: "Замовлення", href: "/orders", count: ordersCount },
        { id: "drafts", label: "Чернетки", href: "/orders/drafts", count: draftsCount },
        { id: "schedules", label: "Регулярні", href: "/orders/schedules" },
      ]}
    />
  );
}
