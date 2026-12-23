import { SCREEN_HINTS } from "@/constants/hints";
import { formatIsoDate } from "@/utils/isoDate";
import type { ProductionQueue } from "@/server/production";
import type { ProductionRealtimeConfig } from "@/server/production-signal";
import { dayLabel } from "@/utils/productionView";
import ButtonLink from "../shared/buttons/ButtonLink";
import ScreenHint from "../shared/hint/ScreenHint";
import ProductionBoard from "./ProductionBoard";
import ProductionDayNav from "./ProductionDayNav";
import ProductionSummary from "./ProductionSummary";
import type { ProductionActions } from "./productionTypes";
import { WallModeButton, WallModeExitButton, WallModeRestore } from "./WallModeControls";

interface ProductionPageContentProps {
  queue: ProductionQueue;
  today: string;
  /** Режим «планшет на стіні»: крупно, на весь екран, зі змін лише кнопка кроку (D66, D388). */
  wall: boolean;
  /** Цех, старший локації й власник (D363): кнопка «Запаковано». Менеджер лише читає. */
  canWork: boolean;
  /** Старший локації й власник (D363): змінити кг і коментар, повернути в роботу. */
  canEdit: boolean;
  /** Цех і старший локації: відкриття екрана запускає день (D72) і знімає «Нове» (D65). */
  isCell: boolean;
  /** Старший локації й власник (D363): режим «на стіні» і кнопка «Готівка» в рядку дій. */
  canUseWall: boolean;
  /** Назва локації для підпису (у режимі «на стіні» шапки застосунку немає). */
  locationLabel: string;
  realtime: ProductionRealtimeConfig | null;
  actions: ProductionActions;
}

/**
 * Екран виробництва (B6, ТЗ 6.4): день, підсумок, черга таблицею чи картками з живим оновленням. У режимі «на
 * стіні» (лише старший локації) екран займає весь простір поверх шапки й меню: великі літери, зі
 * змін лише «Запаковано» й «Видано» (D388), завжди сьогоднішній день. Цін і сум тут немає ні для кого.
 */
export default function ProductionPageContent({
  queue,
  today,
  wall,
  canWork,
  canEdit,
  isCell,
  canUseWall,
  locationLabel,
  realtime,
  actions,
}: ProductionPageContentProps) {
  const board = (
    <ProductionBoard
      cards={queue.cards}
      date={queue.date}
      generatedAt={queue.generatedAt}
      isToday={queue.date === today}
      wall={wall}
      canWork={canWork}
      canEdit={canEdit}
      isCell={isCell}
      showLocation={queue.locationId === null}
      realtime={realtime}
      actions={actions}
      toolbarExtra={
        canUseWall ? (
          <>
            <WallModeButton />
            <ButtonLink href="/cash" variant="outline" size="sm">
              Готівка
            </ButtonLink>
          </>
        ) : null
      }
    />
  );

  if (wall) {
    return (
      <div className="fixed inset-0 z-45 overflow-y-auto bg-white px-6 pt-[max(1.5rem,env(safe-area-inset-top))] pb-10">
        <div className="mx-auto flex max-w-screen-2xl flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <div className="flex flex-col gap-1">
              <h1 className="text-wall-title text-navy">Виробництво, {locationLabel}</h1>
              <p className="text-lead text-grey-text">
                {dayLabel(queue.date, today)}, {formatIsoDate(queue.date)}
              </p>
            </div>
            {/* Підсумок у рядку заголовка (D387): більше місця для замовлень. */}
            <div className="min-w-0 max-lg:order-last max-lg:basis-full lg:flex-1">
              <ProductionSummary summary={queue.summary} />
            </div>
            <WallModeExitButton />
          </div>
          {board}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {canUseWall ? <WallModeRestore /> : null}
      {/* День і підсумок одним рядком (D387), щоб замовлення починались вище. */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-5">
        <div className="shrink-0">
          <ProductionDayNav date={queue.date} today={today} />
        </div>
        <div className="min-w-0 lg:flex-1">
          <ProductionSummary summary={queue.summary} />
        </div>
      </div>
      <ScreenHint
        placement="header"
        hint={SCREEN_HINTS.production}
        access={{ work: canWork, edit: canEdit, wall: canUseWall }}
      />
      {board}
    </div>
  );
}
