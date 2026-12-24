"use client";

import { useActionState, useState } from "react";
import type { FixedChange } from "@/server/finance/expenses";
import { formatDateTime } from "@/utils/formatDate";
import { INITIAL_FORM_STATE } from "@/utils/formState";
import { monthTitle } from "@/utils/month";
import type { FormAction } from "../clientsPage/clientActions";
import MainButton from "../shared/buttons/MainButton";
import Form from "../shared/form/Form";
import FormMessage from "../shared/form/FormMessage";
import Text from "../shared/texts/Text";
import { changeTitle } from "./fixedChange";

/** «Видалити» біля суми: спершу перепитує, бо повернути її можна лише новим внесенням. */
function DeleteChange({ action, id }: { action: FormAction; id: string }) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);
  const [isAsking, setIsAsking] = useState(false);
  if (!isAsking) {
    return (
      <MainButton
        type="button"
        variant="danger"
        size="sm"
        fullWidth={false}
        className="self-start"
        onClick={() => setIsAsking(true)}
      >
        Видалити
      </MainButton>
    );
  }
  return (
    <Form action={formAction}>
      <input type="hidden" name="id" value={id} />
      <Text variant="muted">Видалити цю суму? Діятиме та, що була до неї.</Text>
      <FormMessage state={state} />
      <div className="flex flex-wrap gap-2">
        <MainButton
          type="submit"
          variant="danger"
          size="sm"
          fullWidth={false}
          isLoading={isPending}
          loadingText="Видаляємо…"
        >
          Так, видалити
        </MainButton>
        <MainButton
          type="button"
          variant="ghost"
          size="sm"
          fullWidth={false}
          onClick={() => setIsAsking(false)}
        >
          Ні
        </MainButton>
      </div>
    </Form>
  );
}

/** Історія постійних сум статті (D373): було, стало, хто й чому; помилкову суму видаляють (D397). */
export default function FixedHistory({
  changes,
  deleteAction,
}: {
  changes: FixedChange[];
  deleteAction: FormAction;
}) {
  return (
    <ul className="flex flex-col divide-y divide-grey-border">
      {changes.map((change) => (
        <li key={change.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
          <div className="flex flex-col gap-0.5">
            <Text variant="label">{changeTitle(change)}</Text>
            <Text>{change.reason ?? "Перша сума"}</Text>
            <Text variant="muted">
              Діє з: {monthTitle(change.month)}. Вніс(ла) {change.author ?? "—"},{" "}
              {formatDateTime(new Date(change.createdAt))}
            </Text>
          </div>
          {change.canDelete ? <DeleteChange action={deleteAction} id={change.id} /> : null}
        </li>
      ))}
    </ul>
  );
}
