import { type OrderDeliveryMethod, orderStatusLabel } from "@/constants/constants";
import type { OrderHistoryItem } from "@/server/order-views";
import { formatDateTime } from "@/utils/formatDate";
import Timeline from "../shared/timeline/Timeline";
import SectionTitle from "../shared/titles/SectionTitle";

/** Підпис запису: створення, перехід статусу або зміна без переходу (з причиною, №1). */
export function historyTitle(
  entry: Pick<OrderHistoryItem, "fromStatus" | "toStatus">,
  method?: OrderDeliveryMethod | null,
): string {
  const label = (status: OrderHistoryItem["toStatus"]) => orderStatusLabel(status, method);
  if (!entry.fromStatus) return `Створено: ${label(entry.toStatus).toLowerCase()}`;
  if (entry.fromStatus === entry.toStatus) return "Змінено замовлення";
  return `${label(entry.fromStatus)} → ${label(entry.toStatus)}`;
}

/** Історія статусів і змін: хто, коли й чому. Перший запис це створення замовлення. */
export default function OrderHistory({
  history,
  deliveryMethod,
}: {
  history: OrderHistoryItem[];
  /** Спосіб доставки замовлення: «Відправлено» стає «Доставлено» чи «Видано» (D367). */
  deliveryMethod?: OrderDeliveryMethod | null;
}) {
  return (
    <section aria-labelledby="order-history" className="flex flex-col gap-3">
      <SectionTitle id="order-history">Історія</SectionTitle>
      <Timeline
        items={history.map((entry) => ({
          id: entry.id,
          title: historyTitle(entry, deliveryMethod),
          meta: `${formatDateTime(entry.changedAt)} · ${entry.changedByName ?? "система"}`,
          body: entry.note || undefined,
        }))}
      />
    </section>
  );
}
