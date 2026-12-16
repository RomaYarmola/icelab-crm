"use client";

import { useState } from "react";
import SegmentedControl from "../shared/chips/SegmentedControl";
import Stepper from "../shared/customizedInput/Stepper";
import Switch from "../shared/customizedInput/Switch";

/** Перемикач, лічильник і сегменти в дії: стан тримає сама сторінка каталогу. */
export default function ControlsDemo() {
  const [sort, setSort] = useState<"new" | "time">("new");
  const [currency, setCurrency] = useState<"uah" | "usd">("uah");
  const [count, setCount] = useState("10");

  return (
    <div className="flex max-w-sm flex-col gap-4">
      <div className="flex flex-col">
        <Switch name="demoRepeats" label="Однакова щомісяця" defaultChecked />
        <Switch
          name="demoSound"
          label="Звук нових замовлень"
          hint="Сигнал на екрані «Виробництво»"
        />
        <Switch name="demoOff" label="Недоступний" disabled />
      </div>
      <Stepper
        label="Скільки боксів"
        min={1}
        max={500}
        value={count}
        onChange={(event) => setCount(event.target.value)}
        hint="Від 1 до 500"
      />
      <Stepper label="З помилкою" defaultValue="0" error="Вкажіть хоча б один бокс." />
      <SegmentedControl
        label="Порядок карток"
        value={sort}
        onChange={setSort}
        options={[
          { value: "new", label: "Нові зверху" },
          { value: "time", label: "За часом" },
        ]}
      />
      <SegmentedControl
        label="Валюта"
        value={currency}
        onChange={setCurrency}
        fullWidth
        options={[
          { value: "uah", label: "Гривні" },
          { value: "usd", label: "Долари" },
        ]}
      />
    </div>
  );
}
