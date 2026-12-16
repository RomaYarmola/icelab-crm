"use client";

import { InputHTMLAttributes, ReactNode, TextareaHTMLAttributes, useId, useState } from "react";
import { cn } from "@/utils/cn";
import IconButton from "../buttons/IconButton";
import EyeIcon from "../icons/EyeIcon";
import EyeOffIcon from "../icons/EyeOffIcon";
import IconSwitch from "../icons/IconSwitch";
import {
  fieldLabelClassName,
  fieldMessageClassName,
  fieldWrapperClassName,
  getFieldClassName,
} from "./fieldStyles";

interface CustomizedInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "className"> {
  name: string;
  label: string;
  /** Текст помилки під полем (українською). Якщо є, поле підсвічується. */
  error?: string;
  /** Підказка під полем, поки помилки немає. */
  hint?: string;
  /** Сховати підпис візуально (він лишається для екранних читалок). */
  isLabelHidden?: boolean;
  as?: "input" | "textarea";
  /** Лише для `as="textarea"`: висота в рядках. */
  rows?: number;
  /**
   * Лише для `type="password"`: показувати пароль текстом. Якщо передано, видимістю керує
   * батьківський компонент (разом з `onPasswordVisibleChange`), інакше поле запам'ятовує її саме.
   */
  isPasswordVisible?: boolean;
  onPasswordVisibleChange?: (isVisible: boolean) => void;
  labelClassName?: string;
  fieldClassName?: string;
  /** Значок зліва в полі (конверт для e-mail, замок для пароля), як у пошуку. Лише для `input`. */
  icon?: ReactNode;
}

/**
 * Поле вводу з підписом, підказкою і помилкою під полем. «Таблетка» 44 px, підпис над полем дрібний (D310).
 * Використовується в усіх формах: з нього складаються логін, користувачі, клієнти, замовлення.
 * Для `type="password"` усередині поля справа з'являється кнопка «показати / сховати пароль»;
 * `icon` ставить значок зліва (екран входу).
 *
 * Вигляд поля (рамка, фокус, тінь) задає `getFieldClassName`, спільний зі списком `CustomizedSelect`.
 */
export default function CustomizedInput({
  name,
  label,
  error,
  hint,
  isLabelHidden = false,
  as = "input",
  rows,
  type = "text",
  isPasswordVisible: isPasswordVisibleProp,
  onPasswordVisibleChange,
  labelClassName = "",
  fieldClassName = "",
  icon,
  ...rest
}: CustomizedInputProps) {
  const id = useId();
  const messageId = `${id}-message`;
  const hasMessage = Boolean(error || hint);
  const [ownPasswordVisible, setOwnPasswordVisible] = useState(false);
  const isPasswordVisible = isPasswordVisibleProp ?? ownPasswordVisible;
  const isPassword = as === "input" && type === "password";

  const fieldClasses = getFieldClassName({
    hasError: Boolean(error),
    isMultiline: as === "textarea",
    className: cn(isPassword && "pr-12", icon && as === "input" && "pl-11.5", fieldClassName),
  });

  const commonProps = {
    id,
    name,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": hasMessage ? messageId : undefined,
    className: fieldClasses,
  };

  return (
    <div className={cn(fieldWrapperClassName, labelClassName)}>
      <label htmlFor={id} className={cn(fieldLabelClassName, isLabelHidden && "sr-only")}>
        {label}
      </label>
      {as === "textarea" ? (
        <textarea
          {...commonProps}
          rows={rows}
          {...(rest as TextareaHTMLAttributes<HTMLTextAreaElement>)}
        />
      ) : (
        <div className="relative">
          {icon ? (
            <span className="pointer-events-none absolute top-1/2 left-4 grid size-5 -translate-y-1/2 place-items-center text-grey-muted *:size-5">
              {icon}
            </span>
          ) : null}
          <input
            {...commonProps}
            type={isPassword && isPasswordVisible ? "text" : type}
            {...rest}
          />
          {isPassword ? (
            <IconButton
              label={isPasswordVisible ? "Сховати пароль" : "Показати пароль"}
              aria-pressed={isPasswordVisible}
              disabled={rest.disabled}
              // Кнопка не забирає фокус у поля, тож можна натиснути її і одразу продовжити вводити.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setOwnPasswordVisible(!isPasswordVisible);
                onPasswordVisibleChange?.(!isPasswordVisible);
              }}
              className="absolute top-1/2 right-0 -translate-y-1/2 text-grey-muted hover:bg-transparent hover:text-navy"
            >
              <IconSwitch
                isOn={isPasswordVisible}
                on={<EyeOffIcon className="size-5" />}
                off={<EyeIcon className="size-5" />}
              />
            </IconButton>
          ) : null}
        </div>
      )}
      {error ? (
        <p id={messageId} role="alert" className={fieldMessageClassName(true)}>
          {error}
        </p>
      ) : hint ? (
        <p id={messageId} className={fieldMessageClassName(false)}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}
