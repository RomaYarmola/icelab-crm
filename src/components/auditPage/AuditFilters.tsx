"use client";

import { AUDIT_SECTION_ORDER, AUDIT_SECTIONS } from "@/server/audit-labels";
import { AUDIT_PARAMS } from "@/utils/auditParams";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import FiltersButton from "../shared/search/FiltersButton";
import FilterSelect from "../shared/search/FilterSelect";
import { useUrlParams } from "../shared/search/useUrlParams";

interface AuditFiltersProps {
  actors: { id: string; name: string }[];
  /** Скільки фільтрів увімкнено: число в підписі кнопки. */
  activeCount: number;
  dateFrom: string;
  dateTo: string;
}

const SECTION_OPTIONS = AUDIT_SECTION_ORDER.map((section) => ({
  value: section,
  label: AUDIT_SECTIONS[section],
}));

/**
 * Фільтри журналу: користувач, розділ і два дні (за київським часом). Стан у адресі сторінки. На
 * широкому екрані поля стоять у рядку поруч із пошуком, як у прототипі (D334); на вужчому вони у
 * вікні «Фільтри» (D320).
 */
export default function AuditFilters({ actors, activeCount, dateFrom, dateTo }: AuditFiltersProps) {
  const { update } = useUrlParams();
  const fields = (isInline: boolean) => (
    <>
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
        onChange={(event) => update({ [AUDIT_PARAMS.from]: event.target.value })}
      />
      <CustomizedInput
        name="to"
        type="date"
        label="До"
        isLabelHidden={isInline}
        defaultValue={dateTo}
        onChange={(event) => update({ [AUDIT_PARAMS.to]: event.target.value })}
      />
    </>
  );
  return (
    <>
      <div className="hidden grid-cols-4 gap-2 xl:grid">{fields(true)}</div>
      <FiltersButton activeCount={activeCount} className="self-start xl:hidden">
        {fields(false)}
      </FiltersButton>
    </>
  );
}
