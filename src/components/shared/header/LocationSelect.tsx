"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { cn } from "@/utils/cn";
import { getButtonClassName } from "../buttons/buttonStyles";
import ChevronIcon from "../icons/ChevronIcon";
import NavAction from "../navigation/NavAction";
import Popup from "../popup/Popup";

export interface LocationSelectOption {
  id: string;
  name: string;
}

interface LocationSelectProps {
  options: LocationSelectOption[];
  /** Вибрана локація або `null` («усі»). */
  selectedId: string | null;
  /** Підпис варіанта «усі», наприклад «Усі локації». */
  allLabel: string;
  /**
   * Короткий підпис «усі» на кнопці («Усі»), як у прототипі (D342): на телефоні й на вужчому
   * комп'ютері (1024–1439), де шапці тісно. На планшеті й від 1440 px повний `allLabel`.
   */
  shortAllLabel?: string;
  /** Серверна дія, що зберігає вибір (id або `null`) і повертає `{ ok }`. */
  action: (locationId: string | null) => Promise<{ ok: boolean }>;
}

/**
 * Вибір локації в шапці для ролей, що бачать усі локації: «Усі локації», «Київ», «Львів».
 * Виглядає як контурна кнопка з шапки дизайну, відкриває попап під кнопкою зі списком. Вибір зберігає серверна
 * дія (cookie), після чого сторінка перечитується вже з новою локацією. Значення в шапці
 * змінюється одразу, а якщо збереження не вдалось, повертається назад.
 */
export default function LocationSelect({
  options,
  selectedId,
  allLabel,
  shortAllLabel,
  action,
}: LocationSelectProps) {
  const router = useRouter();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [current, setCurrent] = useState(selectedId);
  const [seen, setSeen] = useState(selectedId);

  // Сервер передав інше значення (наприклад, після перечитування сторінки): беремо його.
  if (seen !== selectedId) {
    setSeen(selectedId);
    setCurrent(selectedId);
  }

  const currentName = options.find((option) => option.id === current)?.name;
  const currentLabel = currentName ?? allLabel;
  const choices: { id: string | null; name: string }[] = [{ id: null, name: allLabel }, ...options];

  function choose(id: string | null) {
    setIsOpen(false);
    if (id === current) return;
    const previous = current;
    setCurrent(id);
    startTransition(async () => {
      const result = await action(id);
      if (!result.ok) {
        setCurrent(previous);
        return;
      }
      router.refresh();
    });
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-busy={isPending}
        aria-label={`Локація: ${currentLabel}. Змінити`}
        onClick={() => setIsOpen(true)}
        className={cn(
          getButtonClassName({ variant: "outline" }),
          "pr-3 pl-3.5",
          isPending && "opacity-60",
        )}
      >
        {currentName || !shortAllLabel ? (
          currentLabel
        ) : (
          <>
            <span className="md:max-lg:hidden wide:hidden">{shortAllLabel}</span>
            <span className="hidden md:max-lg:inline wide:inline">{allLabel}</span>
          </>
        )}
        <ChevronIcon
          className={cn("size-4 shrink-0 text-grey-muted transition", isOpen && "rotate-180")}
        />
      </button>
      <Popup
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        label="Вибір локації"
        placement="top"
        anchorRef={triggerRef}
      >
        <div role="group" aria-label="Локація" className="flex flex-col gap-1">
          {choices.map((choice) => {
            const isSelected = choice.id === current;
            return (
              <NavAction
                key={choice.id ?? "all"}
                aria-pressed={isSelected}
                isActive={isSelected}
                isChecked={isSelected}
                onClick={() => choose(choice.id)}
              >
                {choice.name}
              </NavAction>
            );
          })}
        </div>
      </Popup>
    </>
  );
}
