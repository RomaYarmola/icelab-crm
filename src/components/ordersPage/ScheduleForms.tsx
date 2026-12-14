"use client";

import { useActionState } from "react";
import { INITIAL_FORM_STATE, type FormState } from "@/utils/formState";
import { WEEKDAYS } from "@/utils/schedule";
import type { FormAction } from "../clientsPage/clientActions";
import DeleteRecordForm from "../clientsPage/DeleteRecordForm";
import MainButton from "../shared/buttons/MainButton";
import Checkbox from "../shared/customizedInput/Checkbox";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import Disclosure from "../shared/disclosure/Disclosure";
import Form from "../shared/form/Form";
import FormMessage from "../shared/form/FormMessage";
import Text from "../shared/texts/Text";

/** Дії графіка для картки замовлення й екрана «Регулярні». */
export interface ScheduleControlActions {
  changeDays: FormAction;
  setPaused: FormAction;
  remove: FormAction;
}

interface DaysFieldsProps {
  state: FormState;
  weekdays: number[];
  untilDate: string | null;
  today: string;
}

function DaysFields({ state, weekdays, untilDate, today }: DaysFieldsProps) {
  const checked = state.values?.weekdays?.split(",").map(Number) ?? weekdays;
  return (
    <>
      <fieldset className="m-0 border-0 p-0">
        <legend className="mb-1 text-body font-semibold text-navy">Дні тижня</legend>
        {/* Сітка в окремому блоці: прапорець і його день тримаються разом. */}
        <div className="grid grid-cols-4 gap-x-4">
          {WEEKDAYS.map((day) => (
            <Checkbox
              key={day.value}
              name="weekdays"
              value={day.value}
              label={day.label}
              defaultChecked={checked.includes(day.value)}
            />
          ))}
        </div>
      </fieldset>
      <CustomizedInput
        type="date"
        name="untilDate"
        label="Повторювати до (необовʼязково)"
        min={today}
        defaultValue={state.values?.untilDate ?? untilDate ?? ""}
      />
    </>
  );
}

interface ScheduleCreateFormProps {
  orderId: string;
  /** День тижня замовлення: позначений наперед. */
  weekday: number;
  today: string;
  action: FormAction;
}

export function ScheduleCreateForm({ orderId, weekday, today, action }: ScheduleCreateFormProps) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);
  return (
    <Disclosure summary="Повторювати щотижня">
      <Form action={formAction}>
        <input type="hidden" name="id" value={orderId} />
        <Text variant="muted">
          CRM створить підтверджені замовлення на місяць наперед з такими самими даними. Ціна
          береться з прайсу чи картки клієнта на кожну дату.
        </Text>
        <DaysFields state={state} weekdays={[weekday]} untilDate={null} today={today} />
        <FormMessage state={state} />
        <MainButton type="submit" isLoading={isPending} loadingText="Створюємо замовлення…">
          Увімкнути повтор
        </MainButton>
      </Form>
    </Disclosure>
  );
}

export function ScheduleFollowingForm({
  orderId,
  action,
}: {
  orderId: string;
  action: FormAction;
}) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);
  return (
    <Disclosure summary="Застосувати це замовлення до наступних">
      <Form action={formAction}>
        <input type="hidden" name="id" value={orderId} />
        <Text variant="muted">
          Спершу змініть і збережіть це замовлення. Пізніші замовлення графіка, які ще не взяли в
          роботу, стануть такими самими.
        </Text>
        <FormMessage state={state} />
        <MainButton type="submit" isLoading={isPending} loadingText="Оновлюємо…">
          Застосувати до наступних
        </MainButton>
      </Form>
    </Disclosure>
  );
}

interface ScheduleControlsProps {
  scheduleId: string;
  weekdays: number[];
  untilDate: string | null;
  isPaused: boolean;
  today: string;
  actions: ScheduleControlActions;
}

/** Зміна днів, пауза й припинення повтору. */
export function ScheduleControls({
  scheduleId,
  weekdays,
  untilDate,
  isPaused,
  today,
  actions,
}: ScheduleControlsProps) {
  const [daysState, daysAction, isSavingDays] = useActionState(
    actions.changeDays,
    INITIAL_FORM_STATE,
  );
  const [pauseState, pauseAction, isPausing] = useActionState(
    actions.setPaused,
    INITIAL_FORM_STATE,
  );
  return (
    <div className="flex flex-col gap-3">
      <Disclosure summary="Змінити дні">
        {/* Ключ: після збереження форма показує нові дні. */}
        <Form action={daysAction} key={`${weekdays.join()}:${untilDate}`}>
          <input type="hidden" name="id" value={scheduleId} />
          <DaysFields state={daysState} weekdays={weekdays} untilDate={untilDate} today={today} />
          <MainButton type="submit" isLoading={isSavingDays} loadingText="Зберігаємо…">
            Зберегти дні
          </MainButton>
        </Form>
      </Disclosure>
      <FormMessage state={daysState} />
      <Form action={pauseAction}>
        <input type="hidden" name="id" value={scheduleId} />
        <input type="hidden" name="paused" value={isPaused ? "0" : "1"} />
        <FormMessage state={pauseState} />
        <MainButton type="submit" variant="outline" isLoading={isPausing}>
          {isPaused ? "Відновити" : "Поставити на паузу"}
        </MainButton>
      </Form>
      <DeleteRecordForm
        action={actions.remove}
        id={scheduleId}
        summary="Припинити повтор"
        confirmLabel="Так, припинити"
        pendingLabel="Припиняємо…"
        warning="Майбутні замовлення цього графіка, які ще не взяли в роботу, буде прибрано."
      />
    </div>
  );
}
