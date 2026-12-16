"use client";

import { useActionState } from "react";
import { INITIAL_FORM_STATE } from "@/utils/formState";
import type { FormAction } from "../clientsPage/clientActions";
import MainButton from "../shared/buttons/MainButton";
import Form from "../shared/form/Form";
import FormMessage from "../shared/form/FormMessage";
import ModalButton from "../shared/modal/ModalButton";
import Text from "../shared/texts/Text";

interface TelegramCodeButtonProps {
  action: FormAction;
  profileId: string;
  userName: string;
  isLinked: boolean;
  disabled: boolean;
}

/**
 * «Створити код» відкриває вікно «Код для Telegram» (D321), як у прототипі: код великими цифрами
 * лишається у вікні, поки його не передадуть людині (раніше він був лише в повідомленні, що зникає).
 */
export default function TelegramCodeButton({
  action,
  profileId,
  userName,
  isLinked,
  disabled,
}: TelegramCodeButtonProps) {
  if (disabled) {
    return (
      <MainButton type="button" size="sm" fullWidth={false} disabled>
        {isLinked ? "Підключити заново" : "Створити код"}
      </MainButton>
    );
  }
  return (
    <ModalButton
      label={isLinked ? "Підключити заново" : "Створити код"}
      title="Код для Telegram"
      subtitle={userName}
      buttonVariant={isLinked ? "outline" : "fill"}
      buttonSize="sm"
      closeOnSuccess={false}
    >
      <CodeForm action={action} profileId={profileId} />
    </ModalButton>
  );
}

/** Код із повідомлення дії: «Код: 123456. …». */
const CODE = /Код: (\S+?)\./;

function CodeForm({ action, profileId }: { action: FormAction; profileId: string }) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);
  const code = state.status === "success" ? state.message?.match(CODE)?.[1] : undefined;
  if (code) {
    return (
      <div className="flex flex-col items-center gap-3 text-center">
        <p className="text-kpi-main tracking-widest text-navy tabular-nums">{code}</p>
        <Text variant="muted">{state.message?.replace(CODE, "").trim()}</Text>
      </div>
    );
  }
  return (
    <Form action={formAction}>
      <input type="hidden" name="profileId" value={profileId} />
      <Text variant="muted">
        Людина надсилає код боту в Telegram: /start КОД. Старий код, якщо був, перестане діяти.
      </Text>
      <FormMessage state={state} />
      <MainButton type="submit" isLoading={isPending} loadingText="Створюємо…">
        Створити код
      </MainButton>
    </Form>
  );
}
