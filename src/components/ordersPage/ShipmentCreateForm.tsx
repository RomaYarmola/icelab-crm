"use client";

import { useActionState, useState } from "react";
import { NP_PAYER_LABELS } from "@/constants/np";
import { INITIAL_FORM_STATE } from "@/utils/formState";
import type { FormAction } from "../clientsPage/clientActions";
import MainButton from "../shared/buttons/MainButton";
import CustomizedSelect from "../shared/customizedSelect/CustomizedSelect";
import Form from "../shared/form/Form";
import FormMessage from "../shared/form/FormMessage";

interface ShipmentCreateFormProps {
  orderId: string;
  /** Платник з замовлення (D356); тут його можна змінити лише для цієї накладної. */
  defaultPayer: string;
  /** Компанія-платник «Третя особа» цієї локації (D400); `null`: не задано. */
  thirdPartyName: string | null;
  createAction: FormAction;
  /** «Порахувати вартість»: лише ролям, що бачать гроші замовлення. */
  priceAction: FormAction | null;
  /** Підпис кнопки: «Створити ТТН» чи «Спробувати ще раз». */
  submitLabel: string;
}

const PAYER_OPTIONS = Object.entries(NP_PAYER_LABELS).map(([value, label]) => ({ value, label }));

/**
 * Створення ТТН: платник (типово з замовлення, D356), «Порахувати вартість» до створення (ТЗ 8.4) і
 * «Створити ТТН». Дві окремі форми з одним вибраним платником.
 */
export default function ShipmentCreateForm({
  orderId,
  defaultPayer,
  thirdPartyName,
  createAction,
  priceAction,
  submitLabel,
}: ShipmentCreateFormProps) {
  const [payer, setPayer] = useState(defaultPayer);
  const [created, createFormAction, isCreating] = useActionState(createAction, INITIAL_FORM_STATE);
  const [priced, priceFormAction, isPricing] = useActionState(
    priceAction ?? createAction,
    INITIAL_FORM_STATE,
  );

  return (
    <div className="flex flex-col gap-3">
      <CustomizedSelect
        name="payerChoice"
        label="Хто платить за доставку"
        options={PAYER_OPTIONS}
        value={payer}
        onChange={(event) => setPayer(event.target.value)}
        hint={
          payer !== "ThirdPerson"
            ? undefined
            : thirdPartyName
              ? `Платить ${thirdPartyName}, безготівкою.`
              : "Третю особу для цієї локації ще не задано: екран «Нова Пошта»."
        }
      />
      {priceAction ? (
        <Form action={priceFormAction}>
          <input type="hidden" name="orderId" value={orderId} />
          <input type="hidden" name="payer" value={payer} />
          <FormMessage state={priced} />
          <MainButton type="submit" variant="outline" isLoading={isPricing} loadingText="Рахуємо…">
            Порахувати вартість
          </MainButton>
        </Form>
      ) : null}
      <Form action={createFormAction}>
        <input type="hidden" name="orderId" value={orderId} />
        <input type="hidden" name="payer" value={payer} />
        <FormMessage state={created} />
        <MainButton type="submit" isLoading={isCreating} loadingText="Створюємо ТТН…">
          {submitLabel}
        </MainButton>
      </Form>
    </div>
  );
}
