"use client";

import { AUDIT_SECTION_ORDER, AUDIT_SECTIONS } from "@/server/audit-labels";
import { AUDIT_PARAMS } from "@/utils/auditParams";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import FilterSelect from "../shared/search/FilterSelect";
import { useDateRange } from "../shared/search/useDateRange";
import { useUrlParams } from "../shared/search/useUrlParams";

interface AuditFiltersProps {
  actors: { id: string; name: string }[];
  dateFrom: string;
  dateTo: string;
}

const SECTION_OPTIONS = AUDIT_SECTION_ORDER.map((section) => ({
  value: section,
  label: AUDIT_SECTIONS[section],
}));

/**
 * Фільтри журналу: користувач, розділ і два дні (за київським часом). Стан у адресі сторінки. Поля
 * видно одразу на будь-якій ширині, як у прототипі (D334, D344): на телефоні по два в рядку під
 * пошуком, ширше в рядку поруч із пошуком.
 */
export default function AuditFilters({ actors, dateFrom, dateTo }: AuditFiltersProps) {
  const { update } = useUrlParams();
  const { rangeRef, applyRange } = useDateRange(({ from, to }) =>
    update({ [AUDIT_PARAMS.from]: from, [AUDIT_PARAMS.to]: to }),
  );
  const isInline = true;
  return (
    <div ref={rangeRef} className="grid grid-cols-2 gap-2.5 md:contents md:*:w-44">
      <FilterSelect
        paramName={AUDIT_PARAMS.actor}
        label="Користувач"
        allLabel="Усі люди"
        options={actors.map((actor) => ({ value: actor.id, label: actor.name }))}
        isLabelHidden={isInline}
      />
      <FilterSelect
        paramName={AUDIT_PARAMS.section}
        label="Розділ"
        allLabel="Усі розділи"
        options={SECTION_OPTIONS}
        isLabelHidden={isInline}
      />
      <CustomizedInput
        name="from"
        type="date"
        label="Від"
        isLabelHidden={isInline}
        defaultValue={dateFrom}
        onChange={applyRange}
      />
      <CustomizedInput
        name="to"
        type="date"
        label="До"
        isLabelHidden={isInline}
        defaultValue={dateTo}
        onChange={applyRange}
      />
    </div>
  );
}
