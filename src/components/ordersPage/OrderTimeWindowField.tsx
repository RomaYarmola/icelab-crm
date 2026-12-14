"use client";

import { formatTimeWindow, parseTimeWindow, timeOptions } from "@/utils/timeWindow";
import CustomizedSelect from "../shared/customizedSelect/CustomizedSelect";
import Text from "../shared/texts/Text";

/** Значення пункту «як записано»: довільний текст, який не складається з часу. */
const AS_WRITTEN = "as-written";

interface OrderTimeWindowFieldProps {
  value: string;
  /** Записане в замовленні: довільний текст лишається в списку, навіть після вибору часу. */
  original: string;
  onChange: (value: string) => void;
}

/**
 * «Вікно часу» вибором: один час або проміжок «з — до». Надсилається те саме поле `timeWindow`
 * текстом; доки нічого не вибрали, записане значення йде назад без змін (з сайту чи Telegram це
 * може бути будь-який текст).
 */
export default function OrderTimeWindowField({
  value,
  original,
  onChange,
}: OrderTimeWindowFieldProps) {
  const parsed = parseTimeWindow(value);
  const written = [value, original].find((text) => text.trim() && !parseTimeWindow(text));
  const isAsWritten = Boolean(written) && value === written;
  const from = parsed?.from ?? "";
  const to = parsed?.to ?? "";
  const times = timeOptions([from, to]);
  const toOption = (time: string) => ({ value: time, label: time });

  return (
    <div className="flex flex-col gap-1.5">
      <input type="hidden" name="timeWindow" value={value} />
      <div className="grid grid-cols-2 gap-3">
        <CustomizedSelect
          name=""
          label="Вікно часу"
          options={[
            { value: "", label: "Не вказано" },
            ...(written ? [{ value: AS_WRITTEN, label: written }] : []),
            ...times.map(toOption),
          ]}
          value={isAsWritten ? AS_WRITTEN : from}
          onChange={({ target }) =>
            onChange(
              target.value === AS_WRITTEN
                ? (written ?? "")
                : formatTimeWindow({ from: target.value, to: to > target.value ? to : "" }),
            )
          }
        />
        <CustomizedSelect
          name=""
          label="До"
          options={[
            { value: "", label: "—" },
            ...times.filter((time) => time > from || time === to).map(toOption),
          ]}
          value={to}
          disabled={!from}
          onChange={({ target }) => onChange(formatTimeWindow({ from, to: target.value }))}
        />
      </div>
      <Text variant="muted">
        {isAsWritten
          ? `Записано: «${written}». Виберіть час, щоб замінити.`
          : "Необов'язково. Для проміжку виберіть і «До»."}
      </Text>
    </div>
  );
}
