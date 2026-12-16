"use client";

import { useActionState } from "react";
import { INITIAL_FORM_STATE } from "@/utils/formState";
import type { FormAction } from "../clientsPage/clientActions";
import MainButton from "../shared/buttons/MainButton";
import BoxIcon from "../shared/icons/BoxIcon";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import Form from "../shared/form/Form";
import FormMessage from "../shared/form/FormMessage";

interface EmptyWeightFormProps {
  action: FormAction;
  boxTypeId: string;
  name: string;
  /** Поточна вага, кг, або `null`. */
  weightKg: string | null;
}

/** Вага порожнього бокса одного типу: додається до ваги посилки в накладній (D127). */
export default function EmptyWeightForm({
  action,
  boxTypeId,
  name,
  weightKg,
}: EmptyWeightFormProps) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);
  const current = weightKg === null ? "" : String(Number(weightKg));
  // Рядок як у прототипі (D338): значок і назва ліворуч, вага з «кг» і «Зберегти» праворуч.
  return (
    <Form action={formAction}>
      <input type="hidden" name="boxTypeId" value={boxTypeId} />
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-ice text-blue">
          <BoxIcon className="size-4" />
        </span>
        {/* Назва не вужча за 160 px: на телефоні поле й «Зберегти» переходять нижче, а не
            обрізають назву («Сосуд Дюара», D340). */}
        <span className="min-w-0 flex-1 basis-40 font-semibold text-navy">{name}</span>
        <div className="w-28">
          <CustomizedInput
            name="weightKg"
            label={`Вага порожнього бокса «${name}»`}
            isLabelHidden
            inputMode="decimal"
            autoComplete="off"
            placeholder="1,5"
            unit="кг"
            defaultValue={state.status === "error" ? (state.values?.weightKg ?? current) : current}
          />
        </div>
        <MainButton
          type="submit"
          variant="outline"
          size="sm"
          fullWidth={false}
          isLoading={isPending}
          loadingText="Зберігаємо…"
        >
          Зберегти
        </MainButton>
      </div>
      <FormMessage state={state} />
    </Form>
  );
}
