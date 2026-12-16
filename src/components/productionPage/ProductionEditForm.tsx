"use client";

import { useActionState } from "react";
import { INITIAL_FORM_STATE } from "@/utils/formState";
import type { FormAction } from "../clientsPage/clientActions";
import MainButton from "../shared/buttons/MainButton";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import ModalButton from "../shared/modal/ModalButton";
import Form from "../shared/form/Form";
import FormMessage from "../shared/form/FormMessage";

interface ProductionEditFormProps {
  orderId: string;
  /** Поточне «виготовити», кг без зайвих нулів. */
  kgToProduce: string;
  /** Кілька видів льоду (D269): «виготовити» окремо на кожен. */
  lines?: { iceTypeId: string; name: string; kgToProduce: string }[];
  comment: string | null;
  action: FormAction;
}

/**
 * Старший локації міняє «виготовити» (кг) і коментар для виробництва прямо з картки (D58): без
 * переходу на сторінку замовлення. Форма у вікні (D320), щоб не заважати основній кнопці.
 */
export default function ProductionEditForm(props: ProductionEditFormProps) {
  return (
    <ModalButton
      label="Змінити кг чи коментар"
      title="Змінити кг чи коментар"
      buttonVariant="ghost"
      buttonSize="sm"
      className="self-start"
    >
      <EditForm {...props} />
    </ModalButton>
  );
}

/** Стан форми всередині вікна: кожне відкриття починається з поточних кг і коментаря. */
function EditForm({ orderId, kgToProduce, lines, comment, action }: ProductionEditFormProps) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);

  return (
    <Form action={formAction}>
      <input type="hidden" name="id" value={orderId} />
      {lines ? (
        lines.map((line) => (
          <CustomizedInput
            key={line.iceTypeId}
            name={`produce:${line.iceTypeId}`}
            label={`Виготовити ${line.name}`}
            unit="кг"
            inputMode="decimal"
            autoComplete="off"
            defaultValue={state.values?.[`produce:${line.iceTypeId}`] ?? line.kgToProduce}
            required
          />
        ))
      ) : (
        <CustomizedInput
          name="kgToProduce"
          label="Виготовити"
          unit="кг"
          inputMode="decimal"
          autoComplete="off"
          defaultValue={state.values?.kgToProduce ?? kgToProduce}
          required
        />
      )}
      <CustomizedInput
        name="comment"
        label="Коментар для виробництва"
        as="textarea"
        defaultValue={state.values?.comment ?? comment ?? ""}
      />
      <FormMessage state={state} />
      <MainButton type="submit" variant="outline" isLoading={isPending} loadingText="Зберігаємо…">
        Зберегти
      </MainButton>
    </Form>
  );
}
