"use client";

import { useActionState } from "react";
import { INITIAL_FORM_STATE } from "@/utils/formState";
import MainButton from "../shared/buttons/MainButton";
import Checkbox from "../shared/customizedInput/Checkbox";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import Form from "../shared/form/Form";
import FormMessage from "../shared/form/FormMessage";
import type { FormAction } from "./clientActions";

interface ClientRentPriceFormProps {
  action: FormAction;
  clientId: string;
  /** Записана своя ціна оренди, порожньо — за прайсом. */
  current: string;
  /** Застави з клієнта не беремо (D365). */
  noDeposit: boolean;
}

/**
 * Умови оренди клієнта: своя ціна за одну відправку (D363, порожнє поле повертає прайс) і чи брати
 * заставу за бокс (D365).
 */
export default function ClientRentPriceForm({
  action,
  clientId,
  current,
  noDeposit,
}: ClientRentPriceFormProps) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);
  const values: Record<string, string> = {
    boxRentPrice: current,
    noBoxDeposit: noDeposit ? "on" : "",
    ...state.values,
  };
  return (
    <Form action={formAction}>
      <input type="hidden" name="clientId" value={clientId} />
      <CustomizedInput
        name="boxRentPrice"
        label="Своя ціна оренди"
        unit="₴/шт"
        inputMode="decimal"
        autoComplete="off"
        placeholder="100"
        defaultValue={values.boxRentPrice}
        hint="За один бокс на одну відправку, для будь-якого виду бокса. Порожнє поле: ціна з прайсу."
      />
      <Checkbox
        name="noBoxDeposit"
        label="Без застави"
        defaultChecked={values.noBoxDeposit === "on"}
        hint="Постійний клієнт із домовленістю: у його замовленнях застава за бокс не додається."
      />
      <FormMessage state={state} />
      <MainButton type="submit" isLoading={isPending} loadingText="Зберігаємо…">
        Зберегти
      </MainButton>
    </Form>
  );
}
