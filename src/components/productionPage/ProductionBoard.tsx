"use client";

import { useRouter } from "next/navigation";
import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { PRODUCTION_REFRESH } from "@/constants/production";
import type { ProductionCard as ProductionCardData } from "@/server/production";
import type { ProductionRealtimeConfig } from "@/server/production-signal";
import { sortProductionQueue } from "@/server/production-rules";
import { formatClock } from "@/utils/productionView";
import MainButton from "../shared/buttons/MainButton";
import Tag from "../shared/chips/Tag";
import EmptyState from "../shared/emptyState/EmptyState";
import RefreshIcon from "../shared/icons/RefreshIcon";
import Notification from "../shared/notification/Notification";
import Text from "../shared/texts/Text";
import { playAlertSound, vibrateAlert } from "./alerts";
import { useDeviceFlag, useProductionSort, writeDeviceFlag } from "./deviceSettings";
import MarkAllSeenForm from "./MarkAllSeenForm";
import ProductionCard from "./ProductionCard";
import { cn } from "@/utils/cn";
import ProductionRow from "./ProductionRow";
import { rowListClassName } from "../shared/rowList/RowList";
import ViewSwitch, { useListView } from "../shared/table/ViewSwitch";
import ProductionSignalButton from "./ProductionSignalButton";
import ProductionWallTable from "./ProductionWallTable";
import type { ProductionActions } from "./productionTypes";
import { useProductionLive } from "./useProductionLive";
import { useWakeLock } from "./useWakeLock";

interface ProductionBoardProps {
  cards: ProductionCardData[];
  date: string;
  /** Коли сервер зібрав ці дані (ISO): «Оновлено о 14:05». */
  generatedAt: string;
  /** Чи це сьогоднішній день (для порожнього стану). */
  isToday: boolean;
  /** Режим «планшет на стіні»: крупно, лише перегляд, екран не гасне. */
  wall: boolean;
  canWork: boolean;
  canEdit: boolean;
  /** Цех і старший локації: показ екрана сам запускає день і знімає «Нове» (у власника ні, D363). */
  isCell: boolean;
  /** Показувати локацію на картках: коли черга охоплює кілька локацій. */
  showLocation: boolean;
  realtime: ProductionRealtimeConfig | null;
  actions: ProductionActions;
  /** Додаткові кнопки в рядку дій перед перемикачем вигляду: «Екран для цеху», «Готівка». */
  toolbarExtra?: ReactNode;
}

/**
 * Черга цеху з живим оновленням (D63–D66). Відповідає за те, що відбувається на самому екрані:
 * оновлення за сигналом із запасним опитуванням, підсвічування «Нове» (воно лишається, поки екран
 * відкритий, хоч сервер уже вважає замовлення побаченим), звук і вібрація при новому замовленні,
 * автозапуск і «побачене» після першого показу, екран що не гасне в режимі «на стіні».
 */
export default function ProductionBoard({
  cards,
  date,
  generatedAt,
  isToday,
  wall,
  canWork,
  canEdit,
  isCell,
  showLocation,
  realtime,
  actions,
  toolbarExtra,
}: ProductionBoardProps) {
  const router = useRouter();
  const { status, refresh } = useProductionLive(realtime);
  const [sound] = useDeviceFlag("sound");
  const [vibration] = useDeviceFlag("vibration");
  const [sortMode, setSortMode] = useProductionSort();
  // Сервер віддає порядок за ТЗ (нові зверху); вибраний на пристрої порядок застосовуємо тут.
  const orderedCards = useMemo(() => sortProductionQueue(cards, sortMode), [cards, sortMode]);
  const wake = useWakeLock(wall);
  // Звичайний екран: «список / картки» (D318). На стіні свій вибір: «таблиця / картки» (D383).
  const [view, setView] = useListView("production", "cards");
  const [wallView, setWallView] = useListView("production-wall", "cards");
  const isList = view === "list" && !wall;
  const isWallTable = wall && wallView === "table";

  // Підсвічені «нові»: усе, що було новим при будь-якому показі, поки екран відкритий.
  const [highlighted, setHighlighted] = useState<ReadonlySet<string>>(
    () => new Set(cards.filter((card) => card.isNew).map((card) => card.id)),
  );
  const [shownCards, setShownCards] = useState(cards);
  if (cards !== shownCards) {
    setShownCards(cards);
    const current = new Set(cards.map((card) => card.id));
    const next = new Set([...highlighted].filter((id) => current.has(id)));
    for (const card of cards) if (card.isNew) next.add(card.id);
    setHighlighted(next);
  }

  // Звук і вібрація, коли під час роботи екрана з'явилось нове замовлення (не при першому показі).
  const known = useRef<{ date: string; ids: Set<string> } | null>(null);
  useEffect(() => {
    const ids = new Set(cards.map((card) => card.id));
    const previous = known.current;
    known.current = { date, ids };
    if (!previous || previous.date !== date) return;
    if (cards.some((card) => card.isNew && !previous.ids.has(card.id))) {
      if (sound) playAlertSound();
      if (vibration) vibrateAlert();
    }
  }, [cards, date, sound, vibration]);

  // Після показу екрана: автозапуск на сьогодні (D72) і «нові» стають побаченими (D65).
  const reported = useRef(new Set<string>());
  const openedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!isCell) return;
    const pending = cards
      .filter((card) => card.isNew && !reported.current.has(card.id))
      .map((card) => card.id);
    if (pending.length === 0 && openedFor.current === date) return;
    const timer = setTimeout(() => {
      openedFor.current = date;
      for (const id of pending) reported.current.add(id);
      void actions.openScreen({ date, seenOrderIds: pending }).then((result) => {
        if (result.status === "ok" && result.started > 0) router.refresh();
      });
    }, PRODUCTION_REFRESH.seenDelayMs);
    return () => clearTimeout(timer);
  }, [cards, date, isCell, actions, router]);

  // Режим «на стіні» пам'ятає пристрій: після перезапуску планшет відкриє його знову.
  useEffect(() => {
    if (wall) writeDeviceFlag("wall", true);
  }, [wall]);

  // «Нове ×» на одній картці (D347): позначка зникає одразу, сервер дізнається, що замовлення
  // побачене, тим самим кроком, що й після показу екрана.
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  const isHighlighted = (card: ProductionCardData) =>
    (card.isNew || highlighted.has(card.id)) && !dismissed.has(card.id);
  function dismissNew(card: ProductionCardData) {
    setDismissed((current) => new Set(current).add(card.id));
    if (canWork && card.isNew) {
      reported.current.add(card.id);
      void actions.openScreen({ date, seenOrderIds: [card.id] });
    }
  }

  const newCount = cards.filter(isHighlighted).length;

  return (
    <div className="flex flex-col gap-4">
      {realtime && status === "down" ? (
        <Notification variant="warning" title="Офлайн: показано збережене">
          Живе оновлення тимчасово не працює, екран оновлюється кожні 15 секунд.
        </Notification>
      ) : null}
      {wall && !wake.supported ? (
        <Notification variant="info">
          Цей браузер не вміє тримати екран увімкненим. Вимкніть автоблокування екрана в
          налаштуваннях планшета.
        </Notification>
      ) : null}

      {/* Один рядок, як у прототипі (D325, D347): ліворуч нові й час, праворуч значки дій, звук,
          «Екран для цеху» й вигляд. На телефоні підписи лише в «Прибрати «Нове»». */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-3">
        <Tag variant={newCount > 0 ? "green" : "neutral"}>нових: {newCount}</Tag>
        <Text variant="muted" className="text-caption">
          Оновлено о {formatClock(generatedAt)}
        </Text>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <MainButton
            variant="outline"
            size="sm"
            fullWidth={false}
            icon={<RefreshIcon className="size-4" />}
            onClick={refresh}
            aria-label="Оновити"
          >
            <span className="max-md:hidden">Оновити</span>
          </MainButton>
          {canWork && !wall && newCount > 0 ? (
            <MarkAllSeenForm date={date} action={actions.markAllSeen} />
          ) : null}
          <ProductionSignalButton sortMode={sortMode} onSortChange={setSortMode} />
          {wall ? null : <div className="flex gap-2 max-md:hidden">{toolbarExtra}</div>}
          {wall ? (
            // Таблиці цеху тісно вужче за 1024 px: там лише картки, перемикача немає.
            <div className="max-lg:hidden">
              <ViewSwitch
                views={["table", "cards"]}
                value={isWallTable ? "table" : "cards"}
                onChange={setWallView}
              />
            </div>
          ) : (
            <ViewSwitch
              views={["list", "cards"]}
              value={view === "list" ? "list" : "cards"}
              onChange={setView}
            />
          )}
        </div>
      </div>

      {cards.length === 0 ? (
        <EmptyState
          title={isToday ? "На сьогодні замовлень немає" : "На цей день замовлень немає"}
        />
      ) : (
        <>
          {isList ? (
            <ul
              aria-label="Замовлення цеху"
              data-view="list"
              className={cn(rowListClassName, "hidden md:flex")}
            >
              {orderedCards.map((card) => (
                <ProductionRow
                  key={card.id}
                  card={card}
                  highlighted={isHighlighted(card)}
                  onDismissNew={wall ? undefined : () => dismissNew(card)}
                  canWork={canWork}
                  canEdit={canEdit}
                  showLocation={showLocation}
                  actions={actions}
                />
              ))}
            </ul>
          ) : null}
          {isWallTable ? (
            <div className="hidden lg:block">
              <ProductionWallTable
                cards={orderedCards}
                isHighlighted={isHighlighted}
                showLocation={showLocation}
              />
            </div>
          ) : null}
          <ul
            className={
              wall
                ? cn("grid gap-4 lg:grid-cols-2 2xl:grid-cols-3", isWallTable && "lg:hidden")
                : // У вигляді «список» картки лишаються лише на телефоні.
                  isList
                  ? "flex flex-col gap-3 md:hidden"
                  : "flex flex-col gap-3 md:grid md:grid-cols-[repeat(auto-fill,minmax(17.5rem,1fr))]"
            }
          >
            {orderedCards.map((card) => (
              <ProductionCard
                key={card.id}
                card={card}
                highlighted={isHighlighted(card)}
                onDismissNew={wall ? undefined : () => dismissNew(card)}
                wall={wall}
                canWork={canWork}
                canEdit={canEdit}
                showLocation={showLocation}
                actions={actions}
              />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
