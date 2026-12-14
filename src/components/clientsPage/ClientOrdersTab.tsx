"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import type { LoadMoreOrdersResult } from "@/app/(app)/orders/actions";
import type { ClientMonthKg } from "@/server/client-orders";
import type { OrderListItem } from "@/server/order-views";
import type { OrderListPage } from "@/server/orders";
import type { WeekPlan } from "@/server/order-schedules";
import { formatKg } from "@/utils/formatNumber";
import MonthBars from "../analyticsPage/MonthBars";
import OrderListRow from "../ordersPage/OrderListRow";
import LoadMoreButton from "../shared/buttons/LoadMoreButton";
import Notification from "../shared/notification/Notification";
import Text from "../shared/texts/Text";
import SectionTitle from "../shared/titles/SectionTitle";
import type { FormAction } from "./clientActions";
import WeekScheduleForm from "./WeekScheduleForm";

export interface ClientOrdersData {
  page: OrderListPage;
  months: ClientMonthKg[];
  /** Скільки замовлень довантажує «Показати ще». */
  pageSize: number;
  loadMore: (query: {
    clientId: string;
    limit: number;
    offset: number;
  }) => Promise<LoadMoreOrdersResult>;
  /** «Графік з минулого тижня» (D297): лише тим, хто створює замовлення. */
  week?: { plan: WeekPlan; action: FormAction };
}

interface ClientOrdersTabProps {
  clientId: string;
  data: ClientOrdersData;
  /** Роль може створювати замовлення: показуємо посилання «Нове замовлення». */
  canCreate: boolean;
}

/**
 * Вкладка «Замовлення» в картці клієнта (ТЗ 6.5, D244): останні замовлення по 20 з кнопкою
 * «Показати ще» і кілограми по місяцях за останні 12 місяців (як в аналітиці). Сум у старшого
 * локації немає: сервер їх не віддає.
 */
export default function ClientOrdersTab({ clientId, data, canCreate }: ClientOrdersTabProps) {
  const [items, setItems] = useState<OrderListItem[]>(data.page.items);
  const [hasMore, setHasMore] = useState(data.page.hasMore);
  // Сервер віддав список заново (після увімкнення повтору): показуємо його, форма лишається на місці.
  const [page, setPage] = useState(data.page);
  if (page !== data.page) {
    setPage(data.page);
    setItems(data.page.items);
    setHasMore(data.page.hasMore);
  }
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const totalKg = data.months.reduce((sum, month) => sum + month.kg, 0);

  function showMore() {
    setError(null);
    startTransition(async () => {
      const result = await data.loadMore({
        clientId,
        limit: data.pageSize,
        offset: items.length,
      });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      // Між запитами могли додати замовлення і зсунути список: однакових не дублюємо.
      setItems((current) => {
        const seen = new Set(current.map((item) => item.id));
        return [...current, ...result.page.items.filter((item) => !seen.has(item.id))];
      });
      setHasMore(result.page.hasMore);
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="client-orders" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <SectionTitle id="client-orders">Останні замовлення</SectionTitle>
          {canCreate ? (
            <Link
              href={`/orders/new?client=${clientId}`}
              className="text-body font-semibold text-blue underline-offset-4 lg:hover:underline"
            >
              Нове замовлення
            </Link>
          ) : null}
        </div>
        {canCreate && data.week ? (
          <WeekScheduleForm clientId={clientId} plan={data.week.plan} action={data.week.action} />
        ) : null}
        {items.length === 0 ? (
          <Text variant="muted">Замовлень ще немає.</Text>
        ) : (
          <ul className="grid gap-3 lg:grid-cols-2">
            {items.map((order) => (
              <OrderListRow key={order.id} order={order} showDate showClient={false} />
            ))}
          </ul>
        )}
        {error ? <Notification variant="error">{error}</Notification> : null}
        {hasMore ? <LoadMoreButton onClick={showMore} isLoading={isPending} /> : null}
      </section>

      <section aria-labelledby="client-orders-months" className="flex flex-col gap-3">
        <SectionTitle id="client-orders-months">Кілограми по місяцях</SectionTitle>
        {totalKg === 0 ? (
          <Text variant="muted">За останні 12 місяців підтверджених замовлень не було.</Text>
        ) : (
          <>
            <Text variant="muted">
              За 12 місяців {formatKg(totalKg)}. Без чернеток і скасованих, як в аналітиці.
            </Text>
            <MonthBars
              label="Кілограми"
              points={data.months.map((month) => ({
                month: month.month,
                value: month.kg,
                text: formatKg(month.kg),
              }))}
            />
          </>
        )}
      </section>
    </div>
  );
}
