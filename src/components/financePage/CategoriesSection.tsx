"use client";

import { useActionState } from "react";
import type { CategoryView } from "@/server/finance/expenses";
import { INITIAL_FORM_STATE } from "@/utils/formState";
import type { FormAction } from "../clientsPage/clientActions";
import MainButton from "../shared/buttons/MainButton";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import Switch from "../shared/customizedInput/Switch";
import CustomizedSelect from "../shared/customizedSelect/CustomizedSelect";
import Disclosure from "../shared/disclosure/Disclosure";
import Form from "../shared/form/Form";
import FormMessage from "../shared/form/FormMessage";
import ModalButton from "../shared/modal/ModalButton";
import Text from "../shared/texts/Text";
import SectionTitle from "../shared/titles/SectionTitle";

function CategoryForm({ action, category }: { action: FormAction; category: CategoryView }) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);
  return (
    <Form action={formAction}>
      <input type="hidden" name="id" value={category.id} />
      <CustomizedInput
        name="name"
        label="Назва статті"
        autoComplete="off"
        maxLength={80}
        defaultValue={state.values?.name ?? category.name}
        required
      />
      <Switch name="isFixed" label="Постійна (щомісяця)" defaultChecked={category.isFixed} />
      <Switch name="isActive" label="Використовується" defaultChecked={category.isActive} />
      {category.isFixed ? (
        <Text variant="muted">
          Якщо зробити статтю змінною чи вимкнути, її сума зупиниться з поточного місяця. Минулі
          місяці не зміняться.
        </Text>
      ) : null}
      <FormMessage state={state} />
      <MainButton type="submit" isLoading={isPending} loadingText="Зберігаємо…">
        Зберегти статтю
      </MainButton>
    </Form>
  );
}

function DeleteCategoryForm({ action, id }: { action: FormAction; id: string }) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);
  return (
    <Form action={formAction} className="border-t border-grey-border pt-4">
      <input type="hidden" name="id" value={id} />
      <Text variant="muted">За цією статтею ще нічого не внесено, її можна видалити.</Text>
      <FormMessage state={state} />
      <MainButton type="submit" variant="danger" isLoading={isPending} loadingText="Видаляємо…">
        Видалити статтю
      </MainButton>
    </Form>
  );
}

/** Вікно статті (D397): назва, постійна чи змінна, вимкнення; без записів її можна й видалити. */
export function CategorySettings({
  category,
  updateAction,
  deleteAction,
}: {
  category: CategoryView;
  updateAction: FormAction;
  deleteAction: FormAction;
}) {
  return (
    <div className="flex flex-col gap-4">
      <CategoryForm action={updateAction} category={category} />
      {category.isUsed ? (
        <Text variant="muted">
          За статтею вже є суми, тож її не видалити, але можна вимкнути перемикачем вище.
        </Text>
      ) : (
        <DeleteCategoryForm action={deleteAction} id={category.id} />
      )}
    </div>
  );
}

function NewCategoryForm({ action, isFixed }: { action: FormAction; isFixed: boolean }) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);
  return (
    <Form action={formAction}>
      <input type="hidden" name="isFixed" value={isFixed ? "1" : ""} />
      <CustomizedInput
        name="name"
        label="Назва статті"
        autoComplete="off"
        defaultValue={state.values?.name ?? ""}
        required
      />
      <CustomizedSelect
        name="kind"
        label="Що це"
        options={[
          { value: "expense", label: "Витрата" },
          { value: "income", label: "Інший дохід" },
        ]}
        defaultValue={state.values?.kind ?? "expense"}
      />
      <FormMessage state={state} />
      <MainButton type="submit" isLoading={isPending} loadingText="Додаємо…">
        Додати статтю
      </MainButton>
    </Form>
  );
}

interface CategoriesSectionProps {
  /** Які статті показує вкладка: постійні чи змінні. */
  isFixed: boolean;
  categories: CategoryView[];
  addAction: FormAction;
  updateAction: FormAction;
  deleteAction: FormAction;
}

/** Статті вкладки (D236, D373, D397): додати, перейменувати, перенести, вимкнути чи видалити. */
export default function CategoriesSection({
  isFixed,
  categories,
  addAction,
  updateAction,
  deleteAction,
}: CategoriesSectionProps) {
  const own = categories.filter((category) => category.isFixed === isFixed);
  return (
    <section aria-labelledby="expense-categories" className="flex flex-col gap-3">
      <SectionTitle id="expense-categories">Статті</SectionTitle>
      <ModalButton
        label="Додати статтю"
        title={isFixed ? "Нова постійна стаття" : "Нова змінна стаття"}
        className="self-start"
      >
        <NewCategoryForm action={addAction} isFixed={isFixed} />
      </ModalButton>
      <Disclosure variant="plain" summary={`Усі статті (${own.length})`}>
        <div className="flex flex-wrap gap-2">
          {own.map((category) => (
            <ModalButton
              key={category.id}
              label={`${category.name}${category.kind === "income" ? " (дохід)" : ""}${
                category.isActive ? "" : ", вимкнена"
              }`}
              title={category.name}
              buttonSize="sm"
            >
              <CategorySettings
                category={category}
                updateAction={updateAction}
                deleteAction={deleteAction}
              />
            </ModalButton>
          ))}
        </div>
      </Disclosure>
    </section>
  );
}
