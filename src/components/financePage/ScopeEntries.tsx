"use client";

import { useState } from "react";
import type { EntryScope } from "@/server/finance/month";
import type { FormAction } from "../clientsPage/clientActions";
import SegmentedControl from "../shared/chips/SegmentedControl";
import Text from "../shared/texts/Text";
import { EntriesForm } from "./MonthForms";

interface ScopeEntriesProps {
  action: FormAction;
  month: string;
  scopes: EntryScope[];
}

/** Спільні статті (без локації) в перемикачі звуться «Разом», як у прототипі. */
const COMMON = "common";

/**
 * Суми статей за місяць з перемикачем «Разом / Київ / Львів» (D321) замість розкривних блоків
 * «Суми: …»: видно одну форму, вибір між ними один дотик.
 */
export default function ScopeEntries({ action, month, scopes }: ScopeEntriesProps) {
  const ordered = [...scopes].sort(
    (a, b) => Number(a.locationId !== null) - Number(b.locationId !== null),
  );
  const [selected, setSelected] = useState(COMMON);
  const current = ordered.find((scope) => (scope.locationId ?? COMMON) === selected) ?? ordered[0];
  if (!current) return null;
  return (
    <div className="flex flex-col gap-3">
      <SegmentedControl
        label="Локація"
        options={ordered.map((scope) => ({
          value: scope.locationId ?? COMMON,
          label: scope.locationId === null ? "Разом" : scope.name,
        }))}
        value={current.locationId ?? COMMON}
        onChange={setSelected}
        className="self-start"
      />
      {current.locationId === null ? (
        <Text variant="muted">Статті без локації: стосуються обох локацій одразу.</Text>
      ) : null}
      <EntriesForm
        key={`${month}:${current.locationId}`}
        action={action}
        month={month}
        scope={current}
      />
    </div>
  );
}
