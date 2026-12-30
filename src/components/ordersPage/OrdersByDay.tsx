import { ReactNode } from "react";
import type { OrderListItem } from "@/server/order-views";
import type { OrderDayTotals } from "@/server/orders";
import { groupByDay } from "./OrdersTable";

interface OrdersByDayProps {
  orders: OrderListItem[];
  /** Кількість і кг кожного дня за всі замовлення, а не лише завантажені. */
  dayTotals?: OrderDayTotals;
  /** Замовлення одного дня: картки або рядки мобільної таблиці. */
  children: (orders: OrderListItem[]) => ReactNode;
}

/**
 * Замовлення по днях (D346), як `.day` у прототипі: над кожним днем назва («Сьогодні, 17 грудня»),
 * кількість замовлень і кг дня праворуч. Ті самі дні й підсумки, що й у таблиці на комп'ютері.
 */
export default function OrdersByDay({ orders, dayTotals, children }: OrdersByDayProps) {
  return (
    <div className="flex flex-col gap-5">
      {groupByDay(orders, dayTotals).map((group) => (
        <section key={group.key} aria-label={String(group.title)} className="flex flex-col gap-2.5">
          <div className="flex items-baseline gap-2.5 px-1 text-body">
            <h2 className="text-h3 text-navy">{group.title}</h2>
            <span className="text-small text-grey-muted max-md:hidden">{group.note}</span>
            <span className="ml-auto text-h3 text-navy tabular-nums">{group.summary}</span>
          </div>
          {children(group.rows)}
        </section>
      ))}
    </div>
  );
}
