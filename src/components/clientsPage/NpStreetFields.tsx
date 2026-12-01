"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import type { NpStreetOption } from "@/server/np/addresses";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import Text from "../shared/texts/Text";

export interface NpStreetValue {
  streetRef: string;
  streetName: string;
  building: string;
  flat: string;
}

interface NpStreetFieldsProps {
  /** Місто з довідника Нової Пошти: без нього вулицю не шукаємо. */
  cityRef: string;
  defaults: NpStreetValue;
  searchStreets: (cityRef: string, query: string) => Promise<NpStreetOption[]>;
  /** Повідомляє, чи обрано вулицю з довідника й вказано будинок. */
  onComplete?: (complete: boolean) => void;
}

const DEBOUNCE_MS = 350;

const optionClassName =
  "flex min-h-11 w-full flex-col items-start justify-center rounded-field border border-grey-field bg-white px-4 py-2 text-left text-body text-navy transition active:scale-[98%] lg:hover:bg-grey-light";

/**
 * Вулиця, будинок і квартира для кур'єра Нової Пошти (D249). Вулицю шукаємо запитом до Нової Пошти
 * (від двох літер) і обираємо зі списку; вибір іде в приховані поля `npStreetRef` і `npStreetName`.
 * Будинок обов'язковий, квартира ні.
 */
export default function NpStreetFields({
  cityRef,
  defaults,
  searchStreets,
  onComplete,
}: NpStreetFieldsProps) {
  const [isSearching, startSearch] = useTransition();
  const [streetText, setStreetText] = useState(defaults.streetName);
  const [streetRef, setStreetRef] = useState(defaults.streetRef);
  const [streetName, setStreetName] = useState(defaults.streetName);
  const [streets, setStreets] = useState<NpStreetOption[]>([]);
  const [building, setBuilding] = useState(defaults.building);
  const timer = useRef<number | null>(null);

  const complete = streetRef !== "" && building.trim() !== "";
  useEffect(() => {
    onComplete?.(complete);
  }, [complete, onComplete]);
  useEffect(() => () => void (timer.current && window.clearTimeout(timer.current)), []);

  function onStreetInput(value: string) {
    setStreetText(value);
    setStreetRef("");
    setStreetName("");
    if (timer.current) window.clearTimeout(timer.current);
    if (value.trim().length < 2) {
      setStreets([]);
      return;
    }
    timer.current = window.setTimeout(
      () => startSearch(async () => setStreets(await searchStreets(cityRef, value))),
      DEBOUNCE_MS,
    );
  }

  function chooseStreet(option: NpStreetOption) {
    setStreetText(option.name);
    setStreetRef(option.ref);
    setStreetName(option.name);
    setStreets([]);
  }

  return (
    <div className="flex flex-col gap-4">
      <input type="hidden" name="npStreetRef" value={streetRef} />
      <input type="hidden" name="npStreetName" value={streetName} />
      <CustomizedInput
        name=""
        label="Вулиця"
        autoComplete="off"
        value={streetText}
        disabled={!cityRef}
        onChange={(event) => onStreetInput(event.target.value)}
        hint={
          !cityRef
            ? "Спочатку оберіть місто."
            : streetRef
              ? "Вулиця з довідника Нової Пошти."
              : "Почніть вводити назву вулиці й оберіть зі списку підказок."
        }
        required
      />
      {cityRef && !streetRef ? (
        streets.length > 0 ? (
          <ul className="flex flex-col gap-2" aria-label="Підказки вулиць">
            {streets.map((option) => (
              <li key={option.ref}>
                <button
                  type="button"
                  className={optionClassName}
                  onClick={() => chooseStreet(option)}
                >
                  {option.name}
                </button>
              </li>
            ))}
          </ul>
        ) : streetText.trim().length >= 2 && !isSearching ? (
          <Text variant="muted">
            Вулиць не знайдено. Перевірте назву (без «вул.») або спробуйте частину слова.
          </Text>
        ) : null
      ) : null}
      <div className="grid grid-cols-2 gap-3">
        <CustomizedInput
          name="building"
          label="Будинок"
          autoComplete="off"
          value={building}
          onChange={(event) => setBuilding(event.target.value)}
          required
        />
        <CustomizedInput
          name="flat"
          label="Квартира, офіс"
          autoComplete="off"
          defaultValue={defaults.flat}
          hint="Необов'язково."
        />
      </div>
    </div>
  );
}
