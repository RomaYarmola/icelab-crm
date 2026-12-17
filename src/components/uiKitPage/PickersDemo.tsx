"use client";

import { useState } from "react";
import { getInitial } from "@/utils/initials";
import StatPills from "../shared/chips/StatPills";
import Tag from "../shared/chips/Tag";
import ProgressBar from "../shared/charts/ProgressBar";
import DownloadIcon from "../shared/icons/DownloadIcon";
import ParcelIcon from "../shared/icons/ParcelIcon";
import TickIcon from "../shared/icons/TickIcon";
import RowGroupHeader from "../shared/rowList/RowGroupHeader";
import StepStrip from "../shared/steps/StepStrip";
import { getButtonClassName } from "../shared/buttons/buttonStyles";
import RowItem from "../shared/rowList/RowItem";
import RowList from "../shared/rowList/RowList";
import RowMenu from "../shared/rowList/RowMenu";
import ChoiceGroup from "../shared/customizedInput/ChoiceGroup";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import OptionList from "../shared/optionList/OptionList";
import DataTable from "../shared/table/DataTable";
import ViewSwitch, { type ListView } from "../shared/table/ViewSwitch";
import Text from "../shared/texts/Text";

const ROWS = [
  { id: "1", number: 12, client: "Кав'ярня «Ранок»", kg: 30 },
  { id: "2", number: 13, client: "Бар «Левів»", kg: 120 },
  { id: "3", number: 14, client: "Дитячі свята «Зайчик»", kg: 8 },
];

/** Вибір «таблетками», поле з календарем і одиницею, підказки, вигляд списку й таблиця (D317). */
export default function PickersDemo() {
  const [delivery, setDelivery] = useState("pickup");
  const [picked, setPicked] = useState("");
  const [view, setView] = useState<ListView>("table");

  return (
    <div className="flex flex-col gap-5">
      <div className="flex max-w-sm flex-col gap-4">
        <ChoiceGroup
          name="demoDelivery"
          label="Спосіб доставки"
          value={delivery}
          onChange={setDelivery}
          options={[
            { value: "pickup", label: "Самовивіз" },
            { value: "our", label: "Наша доставка" },
            { value: "np", label: "Нова Пошта" },
          ]}
        />
        <CustomizedInput
          name="demoDate"
          type="date"
          label="Дата виконання"
          defaultValue="2026-12-16"
        />
        <CustomizedInput
          name="demoKg"
          label="Продано"
          unit="кг"
          inputMode="decimal"
          defaultValue="30"
        />
        <div className="flex flex-col gap-1.5">
          <CustomizedInput name="demoClient" label="Клієнт" defaultValue="ка" />
          <OptionList
            label="Знайдені клієнти"
            onSelect={setPicked}
            options={[
              { key: "АА1", code: "АА1", title: "Кав'ярня «Ранок»", subtitle: "+38 050 000 00 01" },
              { key: "ВС2", code: "ВС2", title: "Бар «Левів»", subtitle: "+38 093 555 44 33" },
            ]}
          />
          {picked ? <Text variant="muted">Обрано: {picked}</Text> : null}
        </div>
      </div>
      <div className="flex items-center justify-between gap-3">
        <Text variant="muted">Перемикач вигляду (лише від md):</Text>
        <ViewSwitch views={["table", "cards", "list"]} value={view} onChange={setView} />
      </div>
      <DataTable
        label="Приклад таблиці"
        getRowKey={(row) => row.id}
        groups={[
          {
            key: "today",
            title: "Сьогодні, 16 грудня",
            summary: "3 замовлення · 158 кг",
            rows: ROWS,
          },
        ]}
        columns={[
          {
            key: "n",
            header: "№",
            widthClassName: "w-20",
            sortValue: (row) => row.number,
            cell: (row) => row.number,
          },
          { key: "c", header: "Клієнт", sortValue: (row) => row.client, cell: (row) => row.client },
          {
            key: "kg",
            header: "Вага",
            align: "end",
            widthClassName: "w-28",
            sortValue: (row) => row.kg,
            cell: (row) => `${row.kg} кг`,
          },
        ]}
      />
      <RowList label="Приклад списку рядками" storageKey="ui-kit">
        <RowGroupHeader title="Сьогодні, 16 грудня" summary={ROWS.length} />
        {ROWS.map((row) => (
          <RowItem
            key={row.id}
            avatar={getInitial(row.client)}
            title={row.client}
            code={`№ ${row.number}`}
            lines={["Самовивіз · Київ"]}
            end={{ value: `${row.kg} кг`, caption: "продано" }}
            side={<Tag variant="green">Запаковано</Tag>}
            // Головна дія на всю ширину картки й «⋯» з рідкісними діями (D343).
            action={
              <button type="button" className={getButtonClassName({ size: "sm" })}>
                Прийняти оплату
              </button>
            }
            menu={
              <RowMenu
                items={[
                  { label: "Відкрити замовлення", href: "/ui-kit" },
                  {
                    label: "Сторно запису",
                    isDanger: true,
                    hasSeparator: true,
                    modal: { title: "Сторно запису", content: "Тут форма з причиною." },
                  },
                ]}
              />
            }
          />
        ))}
      </RowList>
      <StepStrip
        label="Приклад смуги кроків"
        steps={[
          {
            icon: <TickIcon />,
            title: "Позначте замовлення",
            hint: "прапорцем зліва",
            state: "done",
          },
          {
            icon: <ParcelIcon />,
            title: "Створіть ТТН",
            hint: "дані підуть у Нову Пошту",
            state: "current",
          },
          { icon: <DownloadIcon />, title: "Роздрукуйте стікери", hint: "один PDF" },
        ]}
      />
      <StatPills
        label="Приклад лічильників"
        items={[
          { value: 3, label: "відправки" },
          { value: 2, label: "готові до ТТН" },
          { value: 1, label: "потрібна дія", isWarning: true },
        ]}
      />
      <div className="flex max-w-sm flex-col gap-1.5">
        <Text variant="muted">Смужка частки: 60 з 100</Text>
        <ProgressBar value={60} max={100} />
      </div>
    </div>
  );
}
