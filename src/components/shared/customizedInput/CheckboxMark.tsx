import { InputHTMLAttributes } from "react";
import TickIcon from "../icons/TickIcon";

type CheckboxMarkProps = Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "type">;

/**
 * Сам квадрат прапорця 24 px: вибраний синій з білою галочкою (як у дизайні). Для рядків, де
 * підпис складніший за текст (картка замовлення, рядок боргу), і всередині `Checkbox`. Підпис
 * задає `<label>` навколо або `aria-label`.
 */
export default function CheckboxMark(props: CheckboxMarkProps) {
  return (
    <span className="relative grid size-6 shrink-0 place-items-center">
      <input
        type="checkbox"
        className="peer size-6 appearance-none rounded-check border-2 border-grey-field bg-white transition checked:border-blue checked:bg-blue hover:border-blue disabled:border-grey-border disabled:bg-grey-light"
        {...props}
      />
      <TickIcon className="pointer-events-none absolute size-4 text-white opacity-0 transition peer-checked:opacity-100" />
    </span>
  );
}
