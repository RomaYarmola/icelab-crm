"use client";

import { useActionState, useState } from "react";
import type { FixedItem } from "@/server/finance/expenses";
import { formatMoney } from "@/utils/formatNumber";
import { INITIAL_FORM_STATE } from "@/utils/formState";
import { monthTitle } from "@/utils/month";
import { parseDecimal } from "@/utils/orderMath";
import type { FormAction } from "../clientsPage/clientActions";
import MainButton from "../shared/buttons/MainButton";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import CustomizedSelect from "../shared/customizedSelect/CustomizedSelect";
import Form from "../shared/form/Form";
import FormMessage from "../shared/form/FormMessage";
import Text from "../shared/texts/Text";

interface FixedAmountFormProps {
  action: FormAction;
  item: FixedItem;
  /** Місяць, відкритий на екрані. */
  month: string;
  /** Місяці, з яких може діяти нова сума. */
  months: string[];
}

const keyOf = (locationId: string | null) => locationId ?? "common";

/** Сума в полі: порожньо, коли витрати в цьому місті немає. */
const shown = (amount: string | null) =>
  Number(amount ?? 0) > 0 ? String(parseDecimal(amount!)) : "";

/**
 * Постійні суми статті (D373, D397): усі міста й «Спільна» поруч, із теперішніми сумами й підсумком.
 * Раніше місто вибирали вкладкою, і замість зміни суми легко було додати ще одну.
 */
export default function FixedAmountForm({ action, item, month, months }: FixedAmountFormProps) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);
  const [amounts, setAmounts] = useState<Record<string, string>>(() =>
    Object.fromEntries(item.places.map((place) => [keyOf(place.locationId), shown(place.amount)])),
  );
  const total = Object.values(amounts).reduce((sum, value) => sum + (parseDecimal(value) || 0), 0);
  const needsReason = item.places.some(
    (place) => place.hasHistory && amounts[keyOf(place.locationId)] !== shown(place.amount),
  );

  return (
    <Form action={formAction}>
      <input type="hidden" name="categoryId" value={item.category.id} />
      {item.places.map((place) => {
        const key = keyOf(place.locationId);
        return (
          <div key={key}>
            <input type="hidden" name={`was:${key}`} value={shown(place.amount)} />
            <CustomizedInput
              name={`amount:${key}`}
              label={place.locationId === null ? "Спільна (обидва міста)" : place.name}
              unit="₴"
              inputMode="decimal"
              autoComplete="off"
              value={amounts[key]}
              onChange={(event) => setAmounts({ ...amounts, [key]: event.target.value })}
            />
          </div>
        );
      })}
      <Text variant="label">Разом за місяць: {formatMoney(total)}</Text>
      <Text variant="muted">Щоб прибрати витрату з міста, залиште поле порожнім.</Text>
      <CustomizedSelect
        name="month"
        label="Діє з місяця"
        options={months.map((value) => ({ value, label: monthTitle(value) }))}
        defaultValue={state.values?.month ?? (months.includes(month) ? month : months.at(-1))}
        hint="І далі щомісяця, до наступної зміни. Попередні місяці не зміняться."
      />
      <CustomizedInput
        as="textarea"
        rows={2}
        name="reason"
        label={needsReason ? "Причина зміни" : "Коментар"}
        maxLength={500}
        defaultValue={state.values?.reason ?? ""}
        required={needsReason}
      />
      <FormMessage state={state} />
      <MainButton type="submit" isLoading={isPending} loadingText="Зберігаємо…">
        Зберегти
      </MainButton>
    </Form>
  );
}
