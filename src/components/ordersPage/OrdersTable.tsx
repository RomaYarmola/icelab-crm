"use client";

import Link from "next/link";
import { DELIVERY_METHOD_LABELS } from "@/constants/orders";
import type { OrderListItem } from "@/server/order-views";
import type { OrderDayTotals } from "@/server/orders";
import { formatLongDate } from "@/utils/formatDate";
import { formatKg, formatMoney, formatNumber } from "@/utils/formatNumber";
import { formatIsoDate, todayIso } from "@/utils/isoDate";
import { dayLabel } from "@/utils/productionView";
import { parseDecimal } from "@/utils/orderMath";
import { pluralUk } from "@/utils/plural";
import OrderMoneyMark from "./OrderMoneyMark";
import OrderStatusChips from "./OrderStatusChips";
import Tag from "../shared/chips/Tag";
import DataTable, { type TableColumn, type TableGroup } from "../shared/table/DataTable";

interface OrdersTableProps {
  orders: OrderListItem[];
  /** Кількість і кг кожного дня за всі замовлення, а не лише завантажені. */
  dayTotals?: OrderDayTotals;
  /** Режим вибору (D299), як у картках: перша колонка з прапорцями. */
  selection?: {
    isChecked: (order: OrderListItem) => boolean;
    isDisabled: (order: OrderListItem) => boolean;
    onToggle: (order: OrderListItem) => void;
  };
}

/**
 * Дні в порядку списку: замовлення приходять уже впорядковані за датою. Кількість і кг дня з
 * підсумку сервера: завантажено може бути лише частину дня.
 */
export function groupByDay(
  orders: OrderListItem[],
  totals: OrderDayTotals = {},
): TableGroup<OrderListItem>[] {
  const today = todayIso();
  const groups = new Map<string, OrderListItem[]>();
  for (const order of orders) {
    groups.set(order.orderDate, [...(groups.get(order.orderDate) ?? []), order]);
  }
  return [...groups].map(([date, rows]) => {
    // Кг дня без скасованих, як у підсумку над списком.
    const kg =
      totals[date]?.kg ??
      rows
        .filter((order) => order.status !== "cancelled")
        .reduce((sum, order) => sum + parseDecimal(order.kgSold), 0);
    // Замовлення, додане після завантаження сторінки, у підсумку ще не враховано.
    const count = Math.max(totals[date]?.orders ?? 0, rows.length);
    return {
      key: date,
      title: `${dayLabel(date, today) === formatIsoDate(date) ? "" : `${dayLabel(date, today)}, `}${formatLongDate(date)}`,
      note: `${count} ${pluralUk(count, ["замовлення", "замовлення", "замовлень"])}`,
      summary: formatKg(kg),
      rows,
    };
  });
}

/**
 * Замовлення таблицею на комп'ютері (D317), як у прототипі: по днях, колонки №, клієнт, вага, лід,
 * доставка, статус і сума (сума лише тим, хто бачить гроші). Сортування за номером, клієнтом,
 * вагою й сумою. Ті самі дані, що й у картці `OrderListRow`.
 */
export default function OrdersTable({ orders, dayTotals, selection }: OrdersTableProps) {
  const showMoney = orders.some((order) => order.total !== undefined);
  // Старший локації сум не бачить: замість «Суми» колонка «Оплата» з міткою (D377).
  const showPayMark = orders.some((order) => order.payMark !== undefined);
  const columns: TableColumn<OrderListItem>[] = [
    {
      key: "number",
      header: "№",
      // Шестизначний номер (100061) і стрілка сортування вміщуються без «100…» (D323).
      widthClassName: "w-28",
      sortValue: (order) => order.number ?? 0,
      cell: (order) => <span className="text-grey-muted tabular-nums">{order.number ?? "—"}</span>,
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
          <Tag variant="plain">{order.clientCode}</Tag>
        </span>
      ),
    },
    {
      key: "kg",
      header: "Вага",
      widthClassName: "w-32",
      sortValue: (order) => parseDecimal(order.kgSold),
      cell: (order) => {
        const sold = parseDecimal(order.kgSold);
        const toProduce = parseDecimal(order.kgToProduce);
        return (
          <span className="flex flex-col tabular-nums">
            <span className="text-h3 text-navy">
              {formatNumber(sold)}
              <small className="ml-0.5 text-small font-semibold text-grey-text">кг</small>
            </span>
            {toProduce !== sold && toProduce > 0 ? (
              <span className="text-small font-semibold text-status-in-production-text">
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
      cell: (order) => <span className="font-semibold text-blue">{order.iceTypeName ?? "—"}</span>,
    },
    {
      key: "delivery",
      header: "Доставка",
      cell: (order) => (
        <span className="text-grey-text">
          {order.locationName ? (
            <>
              <span className="font-semibold text-navy">{order.locationName}</span>
              {" · "}
            </>
          ) : null}
          {DELIVERY_METHOD_LABELS[order.deliveryMethod]}
        </span>
      ),
    },
    {
      key: "status",
      header: "Статус",
      // Найдовша мітка («У виробництві», «Відправлено») не обрізається.
      widthClassName: "w-48",
      cell: (order) => (
        <span className="flex flex-col items-start gap-1 whitespace-normal">
          <OrderStatusChips order={order} />
          {showMoney ? <OrderMoneyMark order={order} /> : null}
        </span>
      ),
    },
    ...(showPayMark
      ? [
          {
            key: "pay",
            header: "Оплата",
            widthClassName: "w-64",
            cell: (order: OrderListItem) => <OrderMoneyMark order={order} />,
          },
        ]
      : []),
    ...(showMoney
      ? [
          {
            key: "total",
            header: "Сума",
            align: "end" as const,
            widthClassName: "w-32",
            sortValue: (order: OrderListItem) => parseDecimal(order.total ?? "0"),
            cell: (order: OrderListItem) => (
              <span className="text-grey-text tabular-nums">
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
      groups={groupByDay(orders, dayTotals)}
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
