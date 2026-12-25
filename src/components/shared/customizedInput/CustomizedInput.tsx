"use client";

import {
  InputHTMLAttributes,
  ReactNode,
  TextareaHTMLAttributes,
  useId,
  useRef,
  useState,
} from "react";
import { cn } from "@/utils/cn";
import IconButton from "../buttons/IconButton";
import Calendar from "../calendar/Calendar";
import CalendarIcon from "../icons/CalendarIcon";
import EyeIcon from "../icons/EyeIcon";
import EyeOffIcon from "../icons/EyeOffIcon";
import IconSwitch from "../icons/IconSwitch";
import Popup from "../popup/Popup";
import {
  fieldLabelClassName,
  fieldMessageClassName,
  fieldWrapperClassName,
  getFieldClassName,
} from "./fieldStyles";
import { setNativeValue } from "./setNativeValue";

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
  /**
   * Одиниця справа всередині поля («кг», «₴», «%»), як у дизайні. Екранна читалка чує її в
   * підписі: «Продано, кг». Лише для `input`.
   */
  unit?: string;
  /** Значок зліва в полі (конверт для e-mail, замок для пароля), як у пошуку. Лише для `input`. */
  icon?: ReactNode;
}

/**
 * Поле вводу з підписом, підказкою і помилкою під полем. «Таблетка» 44 px, підпис над полем дрібний (D310).
 * Використовується в усіх формах: з нього складаються логін, користувачі, клієнти, замовлення.
 * Для `type="password"` усередині поля справа з'являється кнопка «показати / сховати пароль»;
 * `icon` ставить значок зліва (екран входу). Для `type="date"` клік у полі чи кнопка справа відкриває
 * спільний `Calendar` (D317); дату можна й надрукувати.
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
  unit,
  ...rest
}: CustomizedInputProps) {
  const id = useId();
  const messageId = `${id}-message`;
  const hasMessage = Boolean(error || hint);
  const [ownPasswordVisible, setOwnPasswordVisible] = useState(false);
  const isPasswordVisible = isPasswordVisibleProp ?? ownPasswordVisible;
  const isPassword = as === "input" && type === "password";
  const isDate = as === "input" && type === "date";
  const inputRef = useRef<HTMLInputElement>(null);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [calendarValue, setCalendarValue] = useState("");

  function openCalendar() {
    const input = inputRef.current;
    if (!input || input.disabled || input.readOnly) return;
    setCalendarValue(input.value);
    setIsCalendarOpen(true);
  }

  function pickDate(date: string) {
    const input = inputRef.current;
    setIsCalendarOpen(false);
    if (!input) return;
    setNativeValue(input, date);
    input.focus();
  }

  const fieldClasses = getFieldClassName({
    hasError: Boolean(error),
    isMultiline: as === "textarea",
    className: cn(
      (isPassword || isDate) && "pr-12",
      // Системну кнопку календаря ховаємо: замість неї наш календар (D317).
      // iPhone малює поле дати системним: ширшим за вікно й з датою по центру (D402).
      isDate &&
        "min-w-0 max-w-full appearance-none [&::-webkit-calendar-picker-indicator]:hidden [&::-webkit-date-and-time-value]:text-left",
      unit && as === "input" && "pr-12",
      icon && as === "input" && "pl-11.5",
      fieldClassName,
    ),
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
        {unit ? <span className="sr-only">, {unit}</span> : null}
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
            ref={inputRef}
            type={isPassword && isPasswordVisible ? "text" : type}
            {...rest}
            onMouseDown={(event) => {
              rest.onMouseDown?.(event);
              // Клік у полі дати відкриває наш календар; дату можна й надрукувати з клавіатури.
              if (!isDate || event.button !== 0) return;
              event.preventDefault();
              event.currentTarget.focus();
              openCalendar();
            }}
            onKeyDown={(event) => {
              rest.onKeyDown?.(event);
              if (isDate && event.altKey && event.key === "ArrowDown") {
                event.preventDefault();
                openCalendar();
              }
            }}
          />
          {isDate ? (
            <>
              <IconButton
                label="Відкрити календар"
                aria-expanded={isCalendarOpen}
                disabled={rest.disabled}
                onClick={openCalendar}
                className="absolute top-1/2 right-0 -translate-y-1/2 text-grey-muted hover:bg-transparent hover:text-navy"
              >
                <CalendarIcon className="size-5" />
              </IconButton>
              <Popup
                isOpen={isCalendarOpen}
                onClose={() => setIsCalendarOpen(false)}
                label={`Календар: ${label}`}
                anchorRef={inputRef}
                className="w-79"
              >
                {isCalendarOpen ? (
                  <Calendar
                    value={calendarValue}
                    min={typeof rest.min === "string" ? rest.min : undefined}
                    max={typeof rest.max === "string" ? rest.max : undefined}
                    onSelect={pickDate}
                    onClear={calendarValue && !rest.required ? () => pickDate("") : undefined}
                  />
                ) : null}
              </Popup>
            </>
          ) : null}
          {unit ? (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-body font-semibold text-grey-muted"
            >
              {unit}
            </span>
          ) : null}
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
