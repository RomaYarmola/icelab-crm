"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { DELIVERY_METHOD_LABELS, PAYMENT_KIND_LABELS } from "@/constants/orders";
import type { ClientDebt, DebtOrder } from "@/server/payment-views";
import { formatMoney } from "@/utils/formatNumber";
import { formatIsoDate } from "@/utils/isoDate";
import { parseDecimal } from "@/utils/orderMath";
import { pluralUk } from "@/utils/plural";
import Tag from "../shared/chips/Tag";
import DataTable, { type TableColumn, type TableGroup } from "../shared/table/DataTable";

interface DebtsTableProps {
  /** Боржники вже в потрібному порядку («за сумою» чи «за терміном»). */
  debts: ClientDebt[];
  /** Кнопка «Деталі» з вікном повідомлення, та сама, що в картці. */
  details: (debt: ClientDebt) => ReactNode;
}

const daysTag = (days: number) => (days > 14 ? "red" : days > 7 ? "amber" : "neutral");

/**
 * Борги таблицею на комп'ютері, як таблиця «Замовлень»: рядок на неоплачене замовлення, згруповані
 * за клієнтом. У рядку групи назва й код клієнта, кількість замовлень, борг і «Деталі». Рядок веде
 * на картку замовлення. Сортування за номером, датою, днями й сумою всередині клієнта.
 */
export default function DebtsTable({ debts, details }: DebtsTableProps) {
  const columns: TableColumn<DebtOrder>[] = [
    {
      key: "number",
      header: "№",
      widthClassName: "w-28",
      sortValue: (order) => order.number ?? 0,
      cell: (order) => (
        <Link
          href={`/orders/${order.id}`}
          className="font-semibold text-navy tabular-nums hover:text-blue"
        >
          {order.number ?? "—"}
        </Link>
      ),
    },
    {
      key: "date",
      header: "Дата",
      widthClassName: "w-32",
      // Рядок ISO: за абеткою, тобто від ранньої дати.
      sortValue: (order) => order.orderDate,
      cell: (order) => <span className="text-grey-text">{formatIsoDate(order.orderDate)}</span>,
    },
    {
      key: "days",
      header: "Без оплати",
      widthClassName: "w-36",
      sortValue: (order) => order.days,
      cell: (order) => (
        <Tag variant={daysTag(order.days)}>
          {order.days} {pluralUk(order.days, ["день", "дні", "днів"])}
        </Tag>
      ),
    },
    {
      key: "delivery",
      header: "Доставка",
      cell: (order) => (
        <span className="text-grey-text">{DELIVERY_METHOD_LABELS[order.deliveryMethod]}</span>
      ),
    },
    {
      key: "payment",
      header: "Оплата",
      widthClassName: "w-32",
      cell: (order) => (
        <span className="text-grey-text">{PAYMENT_KIND_LABELS[order.paymentKind]}</span>
      ),
    },
    {
      key: "remaining",
      header: "Борг",
      align: "end",
      widthClassName: "w-36",
      sortValue: (order) => parseDecimal(order.remaining),
      cell: (order) => (
        <span className="font-semibold text-navy tabular-nums">
          {formatMoney(parseDecimal(order.remaining))}
        </span>
      ),
    },
  ];

  const groups: TableGroup<DebtOrder>[] = debts.map((debt) => ({
    key: debt.clientId,
    title: (
      <span className="inline-flex items-center gap-2">
        {debt.clientName}
        <Tag variant="plain">{debt.clientCode}</Tag>
      </span>
    ),
    note: `${debt.orders.length} ${pluralUk(debt.orders.length, ["замовлення", "замовлення", "замовлень"])}`,
    summary: (
      <span className="inline-flex items-center gap-3">
        {formatMoney(parseDecimal(debt.total))}
        {details(debt)}
      </span>
    ),
    rows: debt.orders,
  }));

  return (
    <DataTable
      label="Борги"
      columns={columns}
      groups={groups}
      getRowKey={(order) => order.id}
      getRowHref={(order) => `/orders/${order.id}`}
    />
  );
}
