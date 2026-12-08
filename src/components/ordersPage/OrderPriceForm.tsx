"use client";

import { useActionState } from "react";
import { INITIAL_FORM_STATE } from "@/utils/formState";
import type { FormAction } from "../clientsPage/clientActions";
import MainButton from "../shared/buttons/MainButton";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import CustomizedSelect from "../shared/customizedSelect/CustomizedSelect";
import Disclosure from "../shared/disclosure/Disclosure";
import Form from "../shared/form/Form";
import FormMessage from "../shared/form/FormMessage";

interface OrderPriceFormProps {
  orderId: string;
  /** Кілька видів льоду (D269): обирають, чию ціну міняти. */
  lines?: { itemId: string; name: string }[];
  action: FormAction;
}

/** Зміна ціни підтвердженого замовлення (лише власник, D52): нова ціна за кг і причина обов'язкова. */
export default function OrderPriceForm({ orderId, lines, action }: OrderPriceFormProps) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);
  const values = { pricePerKg: "", note: "", ...state.values };

  return (
    <Disclosure summary="Змінити ціну">
      <Form action={formAction}>
        <input type="hidden" name="id" value={orderId} />
        {lines && lines.length > 1 ? (
          <CustomizedSelect
            name="itemId"
            label="Який лід"
            options={lines.map((line) => ({ value: line.itemId, label: line.name }))}
            defaultValue={state.values?.itemId ?? lines[0]!.itemId}
          />
        ) : null}
        <CustomizedInput
          name="pricePerKg"
          label="Нова ціна, ₴/кг"
          inputMode="decimal"
          autoComplete="off"
          placeholder="70"
          defaultValue={values.pricePerKg}
          required
        />
        <CustomizedInput
          name="note"
          label="Причина зміни"
          as="textarea"
          defaultValue={values.note}
          hint="Обов'язково: зміна й причина лишаються в історії."
          required
        />
        <FormMessage state={state} />
        <MainButton type="submit" isLoading={isPending} loadingText="Зберігаємо…">
          Зберегти нову ціну
        </MainButton>
      </Form>
    </Disclosure>
  );
}
