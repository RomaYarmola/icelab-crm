"use client";

import { useActionState } from "react";
import { INITIAL_FORM_STATE } from "@/utils/formState";
import MainButton from "../shared/buttons/MainButton";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import CustomizedSelect, { type SelectOption } from "../shared/customizedSelect/CustomizedSelect";
import Form from "../shared/form/Form";
import FormMessage from "../shared/form/FormMessage";
import type { FormAction } from "./clientActions";

interface ClientPriceFormProps {
  action: FormAction;
  clientId: string;
  /** Типи льоду для вибору (разом із «для будь-якого типу»). */
  iceTypeOptions: SelectOption[];
  /** Міста: кожному своє поле ціни. Порожнє поле міста нічого не змінює. */
  locations: { id: string; name: string }[];
  /** Сьогоднішня дата `YYYY-MM-DD`: початкове значення дати. */
  today: string;
}

/**
 * Форма «нова ціна від дати» для ціни клієнта (D45, D308). У кожного міста своє поле: заповніть те
 * місто, для якого міняєте ціну, а якщо ціна однакова в обох, вкажіть її в обох полях. Стара ціна
 * закривається днем перед новою датою, історія лишається.
 */
export default function ClientPriceForm({
  action,
  clientId,
  iceTypeOptions,
  locations,
  today,
}: ClientPriceFormProps) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);
  const values: Record<string, string> = { iceTypeId: "", validFrom: today, ...state.values };

  return (
    <Form action={formAction}>
      <input type="hidden" name="clientId" value={clientId} />
      <CustomizedSelect
        name="iceTypeId"
        label="Тип льоду"
        options={iceTypeOptions}
        defaultValue={values.iceTypeId ?? ""}
      />
      {locations.map((location) => (
        <CustomizedInput
          key={location.id}
          name={`price_${location.id}`}
          label={`Ціна для міста ${location.name}, ₴/кг`}
          inputMode="decimal"
          autoComplete="off"
          placeholder="75"
          defaultValue={values[`price_${location.id}`] ?? ""}
        />
      ))}
      <CustomizedInput
        name="validFrom"
        type="date"
        label="Діє з дати"
        defaultValue={values.validFrom}
        hint="Заповніть місто, для якого міняєте ціну: порожнє поле його не змінює. Якщо ціна однакова в обох містах, вкажіть її в обох полях. Стара ціна закриється днем раніше, історія збережеться. Можна вказати майбутню дату."
        required
      />
      <FormMessage state={state} />
      <MainButton type="submit" isLoading={isPending} loadingText="Зберігаємо…">
        Зберегти ціну
      </MainButton>
    </Form>
  );
}
