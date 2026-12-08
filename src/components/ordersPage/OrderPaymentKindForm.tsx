"use client";

import { useActionState } from "react";
import { PAYMENT_KIND_LABELS, SELECTABLE_PAYMENT_KINDS } from "@/constants/orders";
import { INITIAL_FORM_STATE } from "@/utils/formState";
import type { FormAction } from "../clientsPage/clientActions";
import MainButton from "../shared/buttons/MainButton";
import CustomizedSelect from "../shared/customizedSelect/CustomizedSelect";
import Disclosure from "../shared/disclosure/Disclosure";
import Form from "../shared/form/Form";
import FormMessage from "../shared/form/FormMessage";

interface OrderPaymentKindFormProps {
  orderId: string;
  action: FormAction;
}

/**
 * «Вказати спосіб оплати» (D258, пункт 4): власник дозаповнює спосіб у замовленні, де його не
 * вказали, навіть після відправки. Лише з «Не вказано» на визначений.
 */
export default function OrderPaymentKindForm({ orderId, action }: OrderPaymentKindFormProps) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);
  return (
    <Disclosure summary="Вказати спосіб оплати">
      <Form action={formAction}>
        <input type="hidden" name="id" value={orderId} />
        <CustomizedSelect
          name="paymentKind"
          label="Спосіб оплати"
          options={[
            { value: "", label: "Оберіть спосіб оплати" },
            ...SELECTABLE_PAYMENT_KINDS.map((value) => ({
              value,
              label: PAYMENT_KIND_LABELS[value],
            })),
          ]}
          defaultValue={state.values?.paymentKind ?? ""}
          hint="У замовленні спосіб оплати не вказали. Виберіть уважно: після відправки замовлення змінити його вже не можна."
          required
        />
        <FormMessage state={state} />
        <MainButton type="submit" isLoading={isPending} loadingText="Зберігаємо…">
          Зберегти спосіб оплати
        </MainButton>
      </Form>
    </Disclosure>
  );
}
