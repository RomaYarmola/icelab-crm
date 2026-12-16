import { BOX_STATUS_LABELS } from "@/server/box-rules";
import type { BoxListItem } from "@/server/boxes";
import {
  BOX_LIST_PARAMS,
  BOX_PAGE_STEP,
  boxListHref,
  countActiveBoxFilters,
  type BoxListFilters,
} from "@/utils/boxListParams";
import { formatIsoDate } from "@/utils/isoDate";
import { INLINE_HINTS, SCREEN_HINTS } from "@/constants/hints";
import ExportButton from "../shared/export/ExportButton";
import ScreenHint from "../shared/hint/ScreenHint";
import BoxIcon from "../shared/icons/BoxIcon";
import BoxesTabs from "./BoxesTabs";
import Fab from "../shared/buttons/Fab";
import ScanIcon from "../shared/icons/ScanIcon";
import ButtonLink from "../shared/buttons/ButtonLink";
import HeaderAction from "../shared/header/HeaderAction";
import EmptyState from "../shared/emptyState/EmptyState";
import FiltersButton from "../shared/search/FiltersButton";
import FilterSelect from "../shared/search/FilterSelect";
import ListToolbar from "../shared/search/ListToolbar";
import SearchField from "../shared/search/SearchField";
import RowItem from "../shared/rowList/RowItem";
import RowList from "../shared/rowList/RowList";
import { BOX_STATUS_VARIANTS } from "./boxStatusVariants";
import Tag from "../shared/chips/Tag";

/** Місце в рядку пошуку для перемикача вигляду реєстру (D330). */
const BOXES_CONTROLS_ID = "boxes-list-controls";

interface BoxesPageContentProps {
  items: BoxListItem[];
  hasMore: boolean;
  filters: BoxListFilters;
  types: { id: string; name: string }[];
  /** Показувати локацію в рядках (власник бачить усі локації). */
  showLocation: boolean;
  canExport: boolean;
}

/**
 * Реєстр боксів (B9, ТЗ 6.7): пошук за кодом, фільтри за статусом і типом, список з кодом, типом,
 * статусом і клієнтом. Показує власник і старший локації. Кнопка «Згенерувати бокси» веде на форму.
 */
export default function BoxesPageContent({
  items,
  hasMore,
  filters,
  types,
  showLocation,
  canExport,
}: BoxesPageContentProps) {
  const active = countActiveBoxFilters(filters);
  return (
    <div className="flex flex-col gap-4">
      <Fab href="/scan" label="Сканер" icon={<ScanIcon />} />
      <BoxesTabs active="registry" showRegistry />
      <ScreenHint placement="header" hint={SCREEN_HINTS.boxStatuses} />
      {canExport ? (
        <ExportButton placement="header" list="boxes" hint={INLINE_HINTS.exportBoxes} />
      ) : null}
      {/* На телефоні сканер відкриває кругла кнопка (D320), «Згенерувати» стоїть над пошуком. */}
      <HeaderAction href="/scan" variant="outline" icon={<ScanIcon className="size-5" />}>
        Сканер
      </HeaderAction>
      <HeaderAction href="/boxes/new">Згенерувати бокси</HeaderAction>
      <ButtonLink href="/boxes/new" variant="outline" fullWidth className="md:hidden">
        Згенерувати бокси
      </ButtonLink>
      <ListToolbar
        controlsId={BOXES_CONTROLS_ID}
        search={<SearchField label="Пошук боксів" placeholder="Код бокса, наприклад K-0012" />}
      >
        <FiltersButton activeCount={active}>
          <FilterSelect
            paramName={BOX_LIST_PARAMS.status}
            label="Статус"
            allLabel="Усі статуси"
            options={Object.entries(BOX_STATUS_LABELS).map(([value, label]) => ({ value, label }))}
          />
          <FilterSelect
            paramName={BOX_LIST_PARAMS.type}
            label="Тип бокса"
            allLabel="Усі типи"
            options={types.map((t) => ({ value: t.id, label: t.name }))}
          />
        </FiltersButton>
      </ListToolbar>

      {items.length === 0 ? (
        <EmptyState
          icon={<BoxIcon />}
          title={filters.search || active > 0 ? "Нічого не знайдено" : "Боксів ще немає"}
          description={
            filters.search || active > 0
              ? "Спробуйте інший код чи приберіть фільтри."
              : "Натисніть «Згенерувати бокси», щоб створити коди й надрукувати наклейки."
          }
        />
      ) : (
        <RowList label="Реєстр боксів" storageKey="box" switchSlotId={BOXES_CONTROLS_ID}>
          {items.map((box) => (
            <RowItem
              key={box.id}
              href={`/boxes/${box.code}`}
              avatar={<BoxIcon className="size-4.5" />}
              title={box.code}
              lines={[
                `${box.boxTypeName}${showLocation ? ` · ${box.locationName}` : ""}`,
                // Клієнт жирним і «· з дати», як у прототипі (D330).
                ...(box.clientName
                  ? [
                      <>
                        <b className="font-semibold text-navy">{box.clientName}</b>
                        {box.issuedAt ? ` · з ${formatIsoDate(box.issuedAt.slice(0, 10))}` : ""}
                      </>,
                    ]
                  : []),
              ]}
              side={<Tag variant={BOX_STATUS_VARIANTS[box.status]}>{box.statusLabel}</Tag>}
            />
          ))}
        </RowList>
      )}
      {hasMore ? (
        <ButtonLink href={boxListHref(filters, filters.shown + BOX_PAGE_STEP)} variant="outline">
          Показати ще
        </ButtonLink>
      ) : null}
    </div>
  );
}
