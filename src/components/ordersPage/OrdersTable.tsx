"use client";

import Link from "next/link";
import { DELIVERY_METHOD_LABELS } from "@/constants/orders";
import type { OrderListItem } from "@/server/order-views";
import { formatLongDate } from "@/utils/formatDate";
import { formatKg, formatMoney, formatNumber } from "@/utils/formatNumber";
import { todayIso } from "@/utils/isoDate";
import { parseDecimal } from "@/utils/orderMath";
import { pluralUk } from "@/utils/plural";
import StatusChip from "../shared/chips/StatusChip";
import Tag from "../shared/chips/Tag";
import DataTable, { type TableColumn, type TableGroup } from "../shared/table/DataTable";

interface OrdersTableProps {
  orders: OrderListItem[];
  /** Режим вибору (D299), як у картках: перша колонка з прапорцями. */
  selection?: {
    isChecked: (order: OrderListItem) => boolean;
    isDisabled: (order: OrderListItem) => boolean;
    onToggle: (order: OrderListItem) => void;
  };
}

/** Дні в порядку списку: замовлення приходять уже впорядковані за датою. */
function groupByDay(orders: OrderListItem[]): TableGroup<OrderListItem>[] {
  const today = todayIso();
  const groups = new Map<string, OrderListItem[]>();
  for (const order of orders) {
    groups.set(order.orderDate, [...(groups.get(order.orderDate) ?? []), order]);
  }
  return [...groups].map(([date, rows]) => {
    const kg = rows.reduce((sum, order) => sum + parseDecimal(order.kgSold), 0);
    return {
      key: date,
      title: `${date === today ? "Сьогодні, " : ""}${formatLongDate(date)}`,
      summary: `${rows.length} ${pluralUk(rows.length, ["замовлення", "замовлення", "замовлень"])} · ${formatKg(kg)}`,
      rows,
    };
  });
}

/**
 * Замовлення таблицею на комп'ютері (D317), як у прототипі: по днях, колонки №, клієнт, вага, лід,
 * доставка, статус і сума (сума лише тим, хто бачить гроші). Сортування за номером, клієнтом,
 * вагою й сумою. Ті самі дані, що й у картці `OrderListRow`.
 */
export default function OrdersTable({ orders, selection }: OrdersTableProps) {
  const showMoney = orders.some((order) => order.total !== undefined);
  const columns: TableColumn<OrderListItem>[] = [
    {
      key: "number",
      header: "№",
      // Шестизначний номер (100061) і стрілка сортування вміщуються без «100…» (D323).
      widthClassName: "w-28",
      sortValue: (order) => order.number ?? 0,
      cell: (order) => <span className="tabular-nums">{order.number ?? "—"}</span>,
    },
    {
      key: "client",
      header: "Клієнт",
      sortValue: (order) => order.clientName,
      cell: (order) => (
        <span className="flex min-w-0 items-center gap-2">
          <Link
            href={`/orders/${order.id}`}
            className="min-w-0 truncate font-semibold text-navy hover:text-blue"
          >
            {order.clientName}
          </Link>
          <Tag variant="neutral">{order.clientCode}</Tag>
        </span>
      ),
    },
    {
      key: "kg",
      header: "Вага",
      align: "end",
      widthClassName: "w-32",
      sortValue: (order) => parseDecimal(order.kgSold),
      cell: (order) => {
        const sold = parseDecimal(order.kgSold);
        const toProduce = parseDecimal(order.kgToProduce);
        return (
          <span className="flex flex-col items-end tabular-nums">
            <span className="font-semibold">{formatKg(sold)}</span>
            {toProduce !== sold && toProduce > 0 ? (
              <span className="text-small text-grey-muted">
                виготовити {formatNumber(toProduce)} кг
              </span>
            ) : null}
          </span>
        );
      },
    },
    {
      key: "ice",
      header: "Лід",
      widthClassName: "w-28",
      cell: (order) => order.iceTypeName ?? "—",
    },
    {
      key: "delivery",
      header: "Доставка",
      cell: (order) => (
        <span className="text-grey-text">
          {[DELIVERY_METHOD_LABELS[order.deliveryMethod], order.locationName]
            .filter(Boolean)
            .join(" · ")}
        </span>
      ),
    },
    {
      key: "status",
      header: "Статус",
      // Найдовша мітка («У виробництві», «Відправлено») не обрізається.
      widthClassName: "w-48",
      cell: (order) => <StatusChip status={order.status} />,
    },
    ...(showMoney
      ? [
          {
            key: "total",
            header: "Сума",
            align: "end" as const,
            widthClassName: "w-32",
            sortValue: (order: OrderListItem) => parseDecimal(order.total ?? "0"),
            cell: (order: OrderListItem) => (
              <span className="font-bold tabular-nums">
                {order.total !== undefined ? formatMoney(parseDecimal(order.total)) : "—"}
              </span>
            ),
          },
        ]
      : []),
  ];

  return (
    <DataTable
      label="Замовлення"
      columns={columns}
      groups={groupByDay(orders)}
      getRowKey={(order) => order.id}
      getRowHref={(order) => `/orders/${order.id}`}
      selection={
        selection
          ? {
              ...selection,
              label: (order) => `Обрати замовлення № ${order.number ?? "—"}, ${order.clientName}`,
            }
          : undefined
      }
    />
  );
}
