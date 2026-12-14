import type { ScheduleSummary } from "@/server/order-schedules";
import { formatIsoDate } from "@/utils/isoDate";
import { formatWeekdays, isoWeekday } from "@/utils/schedule";
import type { FormAction } from "../clientsPage/clientActions";
import MainLink from "../shared/links/MainLink";
import Text from "../shared/texts/Text";
import SubTitle from "../shared/titles/SubTitle";
import {
  type ScheduleControlActions,
  ScheduleControls,
  ScheduleCreateForm,
  ScheduleFollowingForm,
} from "./ScheduleForms";

export interface OrderScheduleProps {
  /** Графік цього замовлення; `null`, якщо не повторюється. */
  summary: ScheduleSummary | null;
  today: string;
  actions: ScheduleControlActions & { create: FormAction; applyFollowing: FormAction };
}

/** Повтор замовлення на картці (D292): власник і менеджер. */
export default function OrderSchedule({
  orderId,
  orderDate,
  status,
  summary,
  today,
  actions,
}: OrderScheduleProps & { orderId: string; orderDate: string; status: string }) {
  if (!summary) {
    if (status === "cancelled") return null;
    if (status === "draft") {
      return (
        <Text variant="muted">Щоб замовлення повторювалось щотижня, спершу підтвердіть його.</Text>
      );
    }
    return (
      <ScheduleCreateForm
        orderId={orderId}
        weekday={isoWeekday(orderDate)}
        today={today}
        action={actions.create}
      />
    );
  }

  return (
    <section aria-labelledby="schedule-title" className="flex flex-col gap-3">
      <SubTitle id="schedule-title">За графіком</SubTitle>
      <Text>
        Щотижня: {formatWeekdays(summary.weekdays)}
        {summary.untilDate ? `, до ${formatIsoDate(summary.untilDate)}` : ""}
        {summary.isPaused ? " · на паузі" : ""}
      </Text>
      {summary.isPaused ? null : (
        <Text variant="muted">Замовлення на місяць наперед створюються самі.</Text>
      )}
      <MainLink href="/orders/schedules">Усі регулярні замовлення</MainLink>
      {status !== "draft" && status !== "cancelled" ? (
        <ScheduleFollowingForm orderId={orderId} action={actions.applyFollowing} />
      ) : null}
      <ScheduleControls
        scheduleId={summary.id}
        weekdays={summary.weekdays}
        untilDate={summary.untilDate}
        isPaused={summary.isPaused}
        today={today}
        actions={actions}
      />
    </section>
  );
}
