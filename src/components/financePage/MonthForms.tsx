"use client";

import { useActionState } from "react";
import type { MonthPageData } from "@/server/finance/month";
import { INITIAL_FORM_STATE } from "@/utils/formState";
import { parseDecimal } from "@/utils/orderMath";
import type { FormAction } from "../clientsPage/clientActions";
import MainButton from "../shared/buttons/MainButton";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import Form from "../shared/form/Form";
import FormMessage from "../shared/form/FormMessage";

/** «1500.00» з бази показуємо в полі як «1500». */
const shown = (value: string | null) => (value === null ? "" : String(parseDecimal(value)));

interface ScopedProps {
  action: FormAction;
  month: string;
}

export function UsdRateForm({ action, month, rate }: ScopedProps & { rate: number | null }) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);

  return (
    <Form action={formAction}>
      <input type="hidden" name="month" value={month} />
      <CustomizedInput
        name="usdRate"
        label="Курс долара за місяць"
        unit="₴"
        inputMode="decimal"
        autoComplete="off"
        defaultValue={state.values?.usdRate ?? (rate === null ? "" : String(rate))}
        required
      />
      <FormMessage state={state} />
      <MainButton type="submit" variant="outline" isLoading={isPending} loadingText="Зберігаємо…">
        Зберегти курс
      </MainButton>
    </Form>
  );
}

export function CommissionForm({
  action,
  month,
  manager,
}: ScopedProps & { manager: MonthPageData["managers"][number] }) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);

  return (
    <Form action={formAction}>
      <input type="hidden" name="month" value={month} />
      <input type="hidden" name="profileId" value={manager.profileId} />
      <CustomizedInput
        name="ratePerKg"
        label={`${manager.name}, ₴ за кг`}
        inputMode="decimal"
        autoComplete="off"
        defaultValue={state.values?.ratePerKg ?? shown(manager.rate)}
        hint="Діє з цього місяця й надалі, доки не зміните. Нуль: без комісійних."
        required
      />
      <FormMessage state={state} />
      <MainButton type="submit" variant="outline" isLoading={isPending} loadingText="Зберігаємо…">
        Зберегти ставку
      </MainButton>
    </Form>
  );
}

/** Закрити чи відкрити місяць. */
export function MonthStateForm({
  action,
  month,
  label,
  hint,
}: ScopedProps & { label: string; hint: string }) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);

  return (
    <Form action={formAction}>
      <input type="hidden" name="month" value={month} />
      <p className="text-body text-grey-text">{hint}</p>
      <FormMessage state={state} />
      <MainButton type="submit" isLoading={isPending} loadingText="Зачекайте…">
        {label}
      </MainButton>
    </Form>
  );
}
