"use client";

import { useActionState } from "react";
import type { CategoryView, PlaceOption, VariableEntry } from "@/server/finance/expenses";
import { INITIAL_FORM_STATE } from "@/utils/formState";
import { parseDecimal } from "@/utils/orderMath";
import type { FormAction } from "../clientsPage/clientActions";
import MainButton from "../shared/buttons/MainButton";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import CustomizedSelect from "../shared/customizedSelect/CustomizedSelect";
import Form from "../shared/form/Form";
import FormMessage from "../shared/form/FormMessage";
import Text from "../shared/texts/Text";

interface ExpenseFormProps {
  action: FormAction;
  categories: CategoryView[];
  places: PlaceOption[];
  /** Дата нового запису. */
  defaultDate: string;
  /** Запис, що виправляють; без нього форма додає новий. */
  entry?: VariableEntry;
}

/** Змінна витрата чи інший дохід: дата, стаття, місто, сума й коментар (D373). */
export default function ExpenseForm({
  action,
  categories,
  places,
  defaultDate,
  entry,
}: ExpenseFormProps) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);
  const initial = {
    spentOn: entry ? (entry.spentOn ?? "") : defaultDate,
    categoryId: entry?.categoryId ?? "",
    locationId: entry?.locationId ?? "",
    amount: entry ? String(parseDecimal(entry.amount)) : "",
    note: entry?.note ?? "",
    ...state.values,
  };
  // Стара стаття запису могла стати постійною чи вимкненою: у цьому записі вона лишається.
  const options = categories
    .filter((item) => (!item.isFixed && item.isActive) || item.id === entry?.categoryId)
    .sort((a, b) => Number(a.kind === "income") - Number(b.kind === "income"));

  return (
    <Form action={formAction}>
      {entry ? <input type="hidden" name="id" value={entry.id} /> : null}
      <CustomizedInput
        name="spentOn"
        label="Дата"
        type="date"
        defaultValue={initial.spentOn}
        required
      />
      <CustomizedSelect
        name="categoryId"
        label="Стаття"
        options={[
          { value: "", label: "Оберіть статтю" },
          ...options.map((item) => ({
            value: item.id,
            label: item.name,
            group: item.kind === "income" ? "Доходи" : "Витрати",
          })),
        ]}
        defaultValue={initial.categoryId}
        required
      />
      <CustomizedSelect
        name="locationId"
        label="Локація"
        options={[
          { value: "", label: "Спільна (обидва міста)" },
          ...places.map((place) => ({ value: place.id, label: place.name })),
        ]}
        defaultValue={initial.locationId}
      />
      <CustomizedInput
        name="amount"
        label="Сума"
        unit="₴"
        inputMode="decimal"
        autoComplete="off"
        defaultValue={initial.amount}
        required
      />
      <CustomizedInput
        as="textarea"
        rows={2}
        name="note"
        label="Коментар"
        maxLength={500}
        defaultValue={initial.note}
      />
      <FormMessage state={state} />
      <MainButton type="submit" isLoading={isPending} loadingText="Зберігаємо…">
        {entry ? "Зберегти" : "Додати"}
      </MainButton>
    </Form>
  );
}

/** Підтвердження видалення запису. */
export function DeleteExpenseForm({ action, id }: { action: FormAction; id: string }) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);
  return (
    <Form action={formAction}>
      <input type="hidden" name="id" value={id} />
      <Text variant="muted">Результат місяця перерахується без цього запису.</Text>
      <FormMessage state={state} />
      <MainButton type="submit" isLoading={isPending} loadingText="Видаляємо…">
        Так, видалити
      </MainButton>
    </Form>
  );
}
