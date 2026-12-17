"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { setLocationAction } from "@/app/(app)/location-actions";
import SegmentedControl from "../shared/chips/SegmentedControl";

interface AnalyticsLocationSwitchProps {
  options: { id: string; name: string }[];
  selectedId: string | null;
  action: typeof setLocationAction;
}

const ALL = "all";

/**
 * Перемикач «Київ / Львів / Разом» над панеллю аналітики (D350), як у прототипі, замість вибору
 * локації в шапці. Вибір той самий, що в шапці інших розділів (cookie): зберігає серверна дія, далі
 * сторінка перечитується.
 */
export default function AnalyticsLocationSwitch({
  options,
  selectedId,
  action,
}: AnalyticsLocationSwitchProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [current, setCurrent] = useState(selectedId ?? ALL);
  const [seen, setSeen] = useState(selectedId);
  if (seen !== selectedId) {
    setSeen(selectedId);
    setCurrent(selectedId ?? ALL);
  }
  return (
    <SegmentedControl
      label="Локація"
      variant="soft"
      fullWidth="phone"
      value={current}
      className={isPending ? "opacity-70" : undefined}
      options={[
        ...options.map((option) => ({ value: option.id, label: option.name })),
        { value: ALL, label: "Разом" },
      ]}
      onChange={(next) => {
        const previous = current;
        setCurrent(next);
        startTransition(async () => {
          const result = await action(next === ALL ? null : next);
          if (!result.ok) {
            setCurrent(previous);
            return;
          }
          router.refresh();
        });
      }}
    />
  );
}
