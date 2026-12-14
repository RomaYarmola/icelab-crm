import { DELIVERY_METHOD_LABELS } from "@/constants/orders";
import type { ScheduleListItem } from "@/server/order-schedules";
import { formatKg } from "@/utils/formatNumber";
import { formatIsoDate } from "@/utils/isoDate";
import { formatWeekdays } from "@/utils/schedule";
import Card from "../shared/cards/Card";
import Tag from "../shared/chips/Tag";
import EmptyState from "../shared/emptyState/EmptyState";
import MainLink from "../shared/links/MainLink";
import Text from "../shared/texts/Text";
import SubTitle from "../shared/titles/SubTitle";
import { type ScheduleControlActions, ScheduleControls } from "./ScheduleForms";

interface SchedulesContentProps {
  items: ScheduleListItem[];
  today: string;
  actions: ScheduleControlActions;
}

/** «Регулярні»: графіки за клієнтами, з найближчим замовленням, паузою й припиненням. */
export default function SchedulesContent({ items, today, actions }: SchedulesContentProps) {
  if (items.length === 0) {
    return (
      <EmptyState
        title="Регулярних замовлень ще немає"
        description="Відкрийте підтверджене замовлення й натисніть «Повторювати щотижня»."
      />
    );
  }
  return (
    <ul className="flex max-w-xl flex-col gap-3">
      {items.map((item) => (
        <Card as="li" key={item.id} className="flex flex-col gap-2">
          <div className="flex items-start justify-between gap-3">
            <SubTitle className="min-w-0 break-words">{item.clientName}</SubTitle>
            <Tag className="shrink-0">{item.clientCode}</Tag>
          </div>
          <Text>
            {formatWeekdays(item.weekdays)}
            {item.untilDate ? `, до ${formatIsoDate(item.untilDate)}` : ""}
            {item.isPaused ? " · на паузі" : ""}
          </Text>
          <Text variant="muted">
            {[
              formatKg(item.kg),
              item.iceTypeName,
              DELIVERY_METHOD_LABELS[item.deliveryMethod],
              item.locationName,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
          {item.place ? <Text variant="muted">{item.place}</Text> : null}
          {item.nextDate ? (
            <MainLink href={`/orders/${item.nextOrderId}`}>
              Наступне замовлення: {formatIsoDate(item.nextDate)}
            </MainLink>
          ) : (
            <Text variant="muted">Наступних замовлень немає.</Text>
          )}
          <ScheduleControls
            scheduleId={item.id}
            weekdays={item.weekdays}
            untilDate={item.untilDate}
            isPaused={item.isPaused}
            today={today}
            actions={actions}
          />
        </Card>
      ))}
    </ul>
  );
}
