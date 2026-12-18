import {
  DELIVERY_METHOD_LABELS,
  SELECTABLE_DELIVERY_METHODS,
  ORDER_STATUS_ORDER,
  STATUS_FILTER_LABELS,
} from "@/constants/orders";
import { ORDER_LIST_PARAMS } from "@/utils/orderListParams";
import FiltersButton from "../shared/search/FiltersButton";
import FilterSelect from "../shared/search/FilterSelect";

interface OrderFiltersProps {
  managers: { id: string; name: string }[];
  /** Скільки фільтрів увімкнено: число в підписі кнопки. */
  activeCount: number;
}

const STATUS_OPTIONS = ORDER_STATUS_ORDER.map((status) => ({
  value: status,
  label: STATUS_FILTER_LABELS[status],
}));

// У фільтрі лише способи, які можна обрати в замовленні (Роман, 20.11.2026).
const DELIVERY_OPTIONS = SELECTABLE_DELIVERY_METHODS.map((value) => ({
  value,
  label: DELIVERY_METHOD_LABELS[value],
}));

/** Фільтри списку замовлень за статусом, менеджером клієнта й способом доставки, у вікні «Фільтри». */
export default function OrderFilters({ managers, activeCount }: OrderFiltersProps) {
  return (
    <FiltersButton activeCount={activeCount}>
      <FilterSelect
        paramName={ORDER_LIST_PARAMS.status}
        label="Статус"
        allLabel="Усі статуси"
        options={STATUS_OPTIONS}
      />
      <FilterSelect
        paramName={ORDER_LIST_PARAMS.manager}
        label="Менеджер клієнта"
        allLabel="Усі менеджери"
        options={managers.map((manager) => ({ value: manager.id, label: manager.name }))}
      />
      <FilterSelect
        paramName={ORDER_LIST_PARAMS.delivery}
        label="Спосіб доставки"
        allLabel="Усі способи"
        options={DELIVERY_OPTIONS}
      />
    </FiltersButton>
  );
}
