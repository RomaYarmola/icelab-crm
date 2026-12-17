"use client";

import { ALL_LOCATIONS_LABEL, ALL_LOCATIONS_SHORT_LABEL } from "@/constants/constants";
import LocationSelect from "../shared/header/LocationSelect";

const OPTIONS = [
  { id: "kyiv", name: "Київ" },
  { id: "lviv", name: "Львів" },
];

/** Демонстрація вибору локації з шапки: збереження вдає успіх, cookie в каталозі не пишеться. */
export default function LocationSelectDemo() {
  return (
    <LocationSelect
      options={OPTIONS}
      selectedId={null}
      allLabel={ALL_LOCATIONS_LABEL}
      shortAllLabel={ALL_LOCATIONS_SHORT_LABEL}
      action={async () => ({ ok: true })}
    />
  );
}
