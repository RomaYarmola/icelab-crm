"use client";

import { BOX_STATUS_LABELS } from "@/server/box-rules";
import { BOX_LIST_PARAMS } from "@/utils/boxListParams";
import CustomizedSelect from "../shared/customizedSelect/CustomizedSelect";
import { useUrlParams } from "../shared/search/useUrlParams";

interface BoxStatusFilterProps {
  types: { id: string; name: string }[];
}

/**
 * Один список «Усі статуси» поруч із пошуком реєстру боксів (D330, D344), як у прототипі: статуси,
 * під ними групою типи боксів. Обране пишеться в той самий параметр адреси, що й раніше (статус
 * або тип), тож посилання й експорт не змінились.
 */
export default function BoxStatusFilter({ types }: BoxStatusFilterProps) {
  const { params, update } = useUrlParams();
  const status = params.get(BOX_LIST_PARAMS.status) ?? "";
  const type = params.get(BOX_LIST_PARAMS.type) ?? "";
  const value = status ? `status:${status}` : type ? `type:${type}` : "";

  return (
    <div className="md:w-50">
      <CustomizedSelect
        name="box-filter"
        label="Статус або тип бокса"
        isLabelHidden
        value={value}
        onChange={(event) => {
          const [kind, id] = event.target.value.split(":");
          update({
            [BOX_LIST_PARAMS.status]: kind === "status" ? (id ?? null) : null,
            [BOX_LIST_PARAMS.type]: kind === "type" ? (id ?? null) : null,
          });
        }}
        options={[
          { value: "", label: "Усі статуси" },
          ...Object.entries(BOX_STATUS_LABELS).map(([id, label]) => ({
            value: `status:${id}`,
            label,
            group: "Статус",
          })),
          ...types.map((boxType) => ({
            value: `type:${boxType.id}`,
            label: boxType.name,
            group: "Тип бокса",
          })),
        ]}
      />
    </div>
  );
}
