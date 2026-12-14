"use client";

import Link from "next/link";
import { useActionState } from "react";
import { DELIVERY_METHOD_LABELS } from "@/constants/orders";
import type { WeekPlan } from "@/server/order-schedules";
import { formatKg } from "@/utils/formatNumber";
import { formatIsoDate } from "@/utils/isoDate";
import { formatWeekdays } from "@/utils/schedule";
import MainButton from "../shared/buttons/MainButton";
import Checkbox from "../shared/customizedInput/Checkbox";
import Disclosure from "../shared/disclosure/Disclosure";
import Form from "../shared/form/Form";
import FormMessage from "../shared/form/FormMessage";
import Text from "../shared/texts/Text";
import { INITIAL_FORM_STATE } from "@/utils/formState";
import type { FormAction } from "./clientActions";

interface WeekScheduleFormProps {
  clientId: string;
  plan: WeekPlan;
  action: FormAction;
}

/**
 * «Зробити графік з минулого тижня» (D297): однакові замовлення зібрані разом зі своїми днями,
 * менеджер лишає галочки на тих, що мають повторюватись.
 */
export default function WeekScheduleForm({ clientId, plan, action }: WeekScheduleFormProps) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);
  const period = `${formatIsoDate(plan.from)} – ${formatIsoDate(plan.to)}`;
  return (
    <Disclosure summary="Зробити графік з минулого тижня">
      <Form action={formAction}>
        <input type="hidden" name="id" value={clientId} />
        {plan.groups.length === 0 ? (
          <Text variant="muted">
            {plan.hadOrders
              ? `Замовлення за ${period} уже повторюються.`
              : `За ${period} підтверджених замовлень не було.`}
          </Text>
        ) : (
          <>
            <Text variant="muted">
              Замовлення за {period}. CRM створить такі самі, уже підтверджені, на місяць наперед.
              Ціна на кожну дату з прайсу чи картки клієнта.
            </Text>
            {plan.groups.map((group) => (
              <Checkbox
                key={group.orderId}
                name="orders"
                value={group.orderId}
                defaultChecked
                label={[
                  formatWeekdays(group.weekdays),
                  [group.kg > 0 ? formatKg(group.kg) : null, group.iceTypeName]
                    .filter(Boolean)
                    .join(" "),
                  DELIVERY_METHOD_LABELS[group.deliveryMethod],
                  group.timeWindow,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                hint={group.place || undefined}
              />
            ))}
          </>
        )}
        <FormMessage state={state} />
        {plan.groups.length > 0 ? (
          <MainButton type="submit" isLoading={isPending} loadingText="Створюємо замовлення…">
            Увімкнути повтор
          </MainButton>
        ) : null}
        <Link href="/orders/schedules" className="text-body font-semibold text-blue">
          Усі регулярні замовлення
        </Link>
      </Form>
    </Disclosure>
  );
}
