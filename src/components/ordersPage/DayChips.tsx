"use client";

import { useState } from "react";
import {
  DAY_PRESET_LABELS,
  DAY_PRESETS,
  type DayPreset,
  ORDER_LIST_PARAMS,
} from "@/utils/orderListParams";
import SegmentedControl from "../shared/chips/SegmentedControl";
import CalendarIcon from "../shared/icons/CalendarIcon";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import Modal from "../shared/modal/Modal";
import { useUrlParams } from "../shared/search/useUrlParams";

interface DayChipsProps {
  dateFrom: string;
  dateTo: string;
}

/**
 * Дні замовлень (D324): сегменти «Вчора», «Сьогодні», «Завтра», «Тиждень» і значок календаря, що
 * відкриває вікно «Інший період» з двома
 * датами. Вибір пишеться в адресу сторінки (`?day=`, `?from=&to=`), тож стан не губиться.
 */
export default function DayChips({ dateFrom, dateTo }: DayChipsProps) {
  const { params, update } = useUrlParams();
  // Показуємо те, що вибрано щойно (до відповіді сервера), а не те, з чим прийшла сторінка.
  // Без параметра `day` це «Сьогодні».
  const hasRange = params.has(ORDER_LIST_PARAMS.from) || params.has(ORDER_LIST_PARAMS.to);
  const requested = params.get(ORDER_LIST_PARAMS.day) ?? "today";
  const current: DayPreset | "range" = hasRange
    ? "range"
    : (DAY_PRESETS.find((preset) => preset === requested) ?? "today");
  const [isRangeOpen, setIsRangeOpen] = useState(false);

  return (
    <div className="flex flex-col gap-3">
      <SegmentedControl
        label="День замовлень"
        variant="soft"
        fullWidth="phone"
        value={current}
        options={[
          ...DAY_PRESETS.map((preset) => ({ value: preset, label: DAY_PRESET_LABELS[preset] })),
          {
            value: "range" as const,
            label: <CalendarIcon className="size-5" />,
            ariaLabel: "Інший період",
          },
        ]}
        onChange={(value) => {
          if (value === "range") {
            setIsRangeOpen(true);
            return;
          }
          setIsRangeOpen(false);
          update({
            [ORDER_LIST_PARAMS.day]: value === "today" ? null : value,
            [ORDER_LIST_PARAMS.from]: null,
            [ORDER_LIST_PARAMS.to]: null,
          });
        }}
      />
      {/* Інший період у вікні, як у прототипі (D324): поля в рядку пошуку розсували б його. */}
      <Modal
        isOpen={isRangeOpen}
        onClose={() => setIsRangeOpen(false)}
        title="Інший період"
        subtitle="Список оновлюється одразу після вибору дати."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <CustomizedInput
            name="from"
            type="date"
            label="Від"
            defaultValue={dateFrom}
            onChange={(event) =>
              update({
                [ORDER_LIST_PARAMS.from]: event.target.value,
                [ORDER_LIST_PARAMS.day]: null,
              })
            }
          />
          <CustomizedInput
            name="to"
            type="date"
            label="До"
            defaultValue={dateTo}
            onChange={(event) =>
              update({
                [ORDER_LIST_PARAMS.to]: event.target.value,
                [ORDER_LIST_PARAMS.day]: null,
              })
            }
          />
        </div>
      </Modal>
    </div>
  );
}
