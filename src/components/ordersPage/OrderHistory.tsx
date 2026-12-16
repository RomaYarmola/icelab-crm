import { ORDER_STATUS_LABELS } from "@/constants/orders";
import type { OrderHistoryItem } from "@/server/order-views";
import { formatDateTime } from "@/utils/formatDate";
import Timeline from "../shared/timeline/Timeline";
import SectionTitle from "../shared/titles/SectionTitle";

/** Підпис запису: створення, перехід статусу або зміна без переходу (з причиною, №1). */
export function historyTitle(entry: Pick<OrderHistoryItem, "fromStatus" | "toStatus">): string {
  if (!entry.fromStatus) return `Створено: ${ORDER_STATUS_LABELS[entry.toStatus].toLowerCase()}`;
  if (entry.fromStatus === entry.toStatus) return "Змінено замовлення";
  return `${ORDER_STATUS_LABELS[entry.fromStatus]} → ${ORDER_STATUS_LABELS[entry.toStatus]}`;
}

/** Історія статусів і змін: хто, коли й чому. Перший запис це створення замовлення. */
export default function OrderHistory({ history }: { history: OrderHistoryItem[] }) {
  return (
    <section aria-labelledby="order-history" className="flex flex-col gap-3">
      <SectionTitle id="order-history">Історія</SectionTitle>
      <Timeline
        items={history.map((entry) => ({
          id: entry.id,
          title: historyTitle(entry),
          meta: `${formatDateTime(entry.changedAt)} · ${entry.changedByName ?? "система"}`,
          body: entry.note || undefined,
        }))}
      />
    </section>
  );
}
