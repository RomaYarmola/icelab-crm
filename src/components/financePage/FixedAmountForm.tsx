"use client";

import { useActionState, useState } from "react";
import type { FixedItem } from "@/server/finance/expenses";
import { formatPrice } from "@/utils/formatNumber";
import { INITIAL_FORM_STATE } from "@/utils/formState";
import { monthTitle } from "@/utils/month";
import type { FormAction } from "../clientsPage/clientActions";
import MainButton from "../shared/buttons/MainButton";
import SegmentedControl from "../shared/chips/SegmentedControl";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import CustomizedSelect from "../shared/customizedSelect/CustomizedSelect";
import Form from "../shared/form/Form";
import FormMessage from "../shared/form/FormMessage";

const COMMON = "common";

interface FixedAmountFormProps {
  action: FormAction;
  item: FixedItem;
  /** Місяць, відкритий на екрані. */
  month: string;
  /** Місяці, з яких може діяти нова сума. */
  months: string[];
}

/** Нова постійна сума (D373): для кого, скільки, з якого місяця й чому. */
export default function FixedAmountForm({ action, item, month, months }: FixedAmountFormProps) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);
  // Спершу місто, для якого сума вже є: найчастіше міняють саме її.
  const first = item.places.find((place) => Number(place.amount ?? 0) > 0) ?? item.places.at(-1)!;
  const [selected, setSelected] = useState(first.locationId ?? COMMON);
  const place = item.places.find((option) => (option.locationId ?? COMMON) === selected) ?? first;

  return (
    <Form action={formAction}>
      <input type="hidden" name="categoryId" value={item.category.id} />
      <input type="hidden" name="locationId" value={place.locationId ?? ""} />
      <SegmentedControl
        label="Локація"
        value={selected}
        onChange={setSelected}
        options={item.places.map((option) => ({
          value: option.locationId ?? COMMON,
          label: option.name,
        }))}
        className="self-start"
      />
      <CustomizedInput
        name="amount"
        label="Сума за місяць"
        unit="₴"
        inputMode="decimal"
        autoComplete="off"
        defaultValue={state.values?.amount ?? ""}
        hint={
          place.amount === null
            ? "Суму ще не вносили."
            : `${monthTitle(month)}: ${formatPrice(place.amount)} ₴. Нуль припиняє витрату.`
        }
        required
      />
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
        label={place.hasHistory ? "Причина зміни" : "Коментар"}
        maxLength={500}
        defaultValue={state.values?.reason ?? ""}
        required={place.hasHistory}
      />
      <FormMessage state={state} />
      <MainButton type="submit" isLoading={isPending} loadingText="Зберігаємо…">
        Зберегти суму
      </MainButton>
    </Form>
  );
}
