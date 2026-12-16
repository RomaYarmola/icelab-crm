import { ReactNode } from "react";
import Tag from "../chips/Tag";
import NavAction from "../navigation/NavAction";

export interface OptionListItem {
  key: string;
  /** Головний рядок: назва клієнта, місто, відділення. */
  title: ReactNode;
  /** Другий рядок дрібніше: телефон, область. */
  subtitle?: ReactNode;
  /** Код у «таблетці» зліва (код клієнта), як у прототипі. */
  code?: string;
}

interface OptionListProps {
  /** Назва списку для екранних читалок: «Знайдені клієнти», «Підказки міст». */
  label: string;
  options: OptionListItem[];
  onSelect: (key: string) => void;
}

/**
 * Список підказок під полем пошуку (клієнт, місто, відділення, вулиця, D317). Панель і пункти ті
 * самі, що у випадному списку `CustomizedSelect` (`Popup` + `NavAction`), тож вибір виглядає
 * однаково скрізь. Пункт від 44 px; код клієнта у «таблетці», під назвою другорядний рядок.
 */
export default function OptionList({ label, options, onSelect }: OptionListProps) {
  return (
    <ul
      aria-label={label}
      className="flex max-h-80 flex-col gap-0.5 overflow-y-auto overscroll-contain rounded-field border border-grey-border bg-white p-1.5 shadow-menu"
    >
      {options.map((option) => (
        <li key={option.key}>
          <NavAction onClick={() => onSelect(option.key)}>
            <span className="flex min-w-0 items-center gap-3">
              {option.code ? (
                <Tag variant="blue" className="min-w-16 justify-center">
                  {option.code}
                </Tag>
              ) : null}
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="font-semibold break-words">{option.title}</span>
                {option.subtitle ? (
                  <span className="text-small font-medium break-words text-grey-muted">
                    {option.subtitle}
                  </span>
                ) : null}
              </span>
            </span>
          </NavAction>
        </li>
      ))}
    </ul>
  );
}
