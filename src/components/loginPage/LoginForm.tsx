"use client";

import { useActionState } from "react";
import { signInAction, signInWithGoogleAction, type SignInFormState } from "@/app/login/actions";
import MainButton from "../shared/buttons/MainButton";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import Form from "../shared/form/Form";
import Notification from "../shared/notification/Notification";
import Image from "next/image";
import LockIcon from "../shared/icons/LockIcon";
import MailIcon from "../shared/icons/MailIcon";

interface LoginFormProps {
  /** Повідомлення, з яким користувача повернуло на вхід (наприклад, відмова після Google). */
  initialMessage?: string;
}

const initialState: SignInFormState = {};

/**
 * Форма входу: e-mail і пароль зі значками в полях, нижче вхід через Google (D315). Поведінка з
 * блока B2 без змін.
 */
export default function LoginForm({ initialMessage }: LoginFormProps) {
  const [state, formAction, isPending] = useActionState(signInAction, initialState);
  const message = state.message ?? initialMessage;

  return (
    <div className="flex w-full flex-col gap-5">
      <Form action={formAction}>
        <CustomizedInput
          name="email"
          type="email"
          label="E-mail"
          autoComplete="username"
          placeholder="name@icelab.ua"
          icon={<MailIcon />}
          defaultValue={state.email}
          required
        />
        <CustomizedInput
          name="password"
          type="password"
          label="Пароль"
          autoComplete="current-password"
          placeholder="Ваш пароль"
          icon={<LockIcon />}
          required
        />
        {message ? <Notification variant="error">{message}</Notification> : null}
        <MainButton type="submit" size="lg" isLoading={isPending} loadingText="Входимо…">
          Увійти
        </MainButton>
      </Form>

      <p className="flex items-center gap-3.5 text-caption font-semibold text-grey-muted before:h-px before:flex-1 before:bg-grey-border after:h-px after:flex-1 after:bg-grey-border">
        або
      </p>

      <Form action={signInWithGoogleAction}>
        <MainButton
          type="submit"
          variant="outline"
          icon={<Image src="/images/login/google.svg" alt="" width={20} height={20} />}
        >
          Увійти через Google
        </MainButton>
      </Form>
    </div>
  );
}
