"use client";

import { ReactNode, useState, useTransition } from "react";
import type { LoadMoreOrdersResult, TransitionOrdersResult } from "@/app/(app)/orders/actions";
import type { OrderStatus } from "@/constants/constants";
import { bulkDoneLabel, bulkForwardLabel, FORWARD_BUTTON_LABELS } from "@/constants/orders";
import type { OrderListItem } from "@/server/order-views";
import type { OrderDayTotals } from "@/server/orders";
import type { OrderListFilters } from "@/utils/orderListParams";
import LoadMoreButton from "../shared/buttons/LoadMoreButton";
import MainButton from "../shared/buttons/MainButton";
import Notification from "../shared/notification/Notification";
import SlotPortal from "../shared/slot/SlotPortal";
import Text from "../shared/texts/Text";
import PageMenu from "../shared/header/PageMenu";
import OrderListRow from "./OrderListRow";
import OrdersByDay from "./OrdersByDay";
import OrdersMobileTable from "./OrdersMobileTable";
import OrdersBulkBar from "./OrdersBulkBar";
import OrdersTable from "./OrdersTable";
import ViewSwitch, { useListView } from "../shared/table/ViewSwitch";
import { cn } from "@/utils/cn";

/** Групова зміна статусу (D299): що роль може змінити групою й чим це робиться. */
export interface OrdersBulk {
  /** З якого статусу куди замовлення переходить групою; статусу немає в карті: групою не змінити. */
  targets: Partial<Record<OrderStatus, OrderStatus>>;
  action: (input: { ids: string[]; to: string }) => Promise<TransitionOrdersResult>;
}

interface OrdersListProps {
  initialItems: OrderListItem[];
  initialHasMore: boolean;
  /** Кількість і кг кожного дня за всі замовлення, а не лише завантажені. */
  dayTotals?: OrderDayTotals;
  /** Пошук і фільтри, з якими сторінка отримала перші замовлення: далі довантажуємо з тими самими. */
  filters: OrderListFilters;
  /** Локація з вибору в шапці (`undefined`: усі). */
  locationId?: string;
  loadMore: (query: {
    dateFrom?: string;
    dateTo?: string;
    statuses?: string[];
    managerId?: string;
    deliveryMethod?: string;
    locationId?: string;
    search?: string;
    offset: number;
  }) => Promise<LoadMoreOrdersResult>;
  /** Що показати, коли замовлень немає («Замовлень ще немає» або «Нічого не знайдено»). */
  empty: ReactNode;
  /** Є в ролей, що можуть змінювати статус групою: вмикає кнопку «Обрати замовлення». */
  bulk?: OrdersBulk;
}

/**
 * Список замовлень частинами (по 30): перші приходять зі сторінки, решта довантажується кнопкою
 * «Показати ще». Сторінка ставить `key` за фільтрами, тож при новому пошуку список починається
 * спочатку.
 */
/** Місце для вибору й перемикача вигляду в рядку вкладок (`OrdersPageContent`). */
export const ORDERS_CONTROLS_ID = "orders-list-controls";

/** Місце для перемикача вигляду поруч із пошуком на телефоні (D346). */
export const ORDERS_PHONE_CONTROLS_ID = "orders-phone-controls";

/**
 * Чи показувати «Обрати замовлення» (D299): роль має групові кроки і в списку є замовлення, яке
 * вона може перевести далі. Сама кнопка стоїть у рядку вкладок (D324).
 */
export function canSelectOrders(items: OrderListItem[], bulk: OrdersBulk | undefined): boolean {
  return Boolean(bulk) && items.some((order) => bulk!.targets[order.status] != null);
}

export default function OrdersList({
  initialItems,
  initialHasMore,
  dayTotals,
  filters,
  locationId,
  loadMore,
  empty,
  bulk,
}: OrdersListProps) {
  const [items, setItems] = useState(initialItems);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [notice, setNotice] = useState<ReactNode>(null);
  const [runningTo, setRunningTo] = useState<string | null>(null);
  const [isRunning, startRun] = useTransition();
  // На комп'ютері типово таблиця, як у прототипі (D317); на телефоні свій вибір, типово картки,
  // а таблиця там коротка, без колонок (D346).
  const [view, setView] = useListView("orders", "table");
  const [phoneView, setPhoneView] = useListView("orders-phone", "cards");
  const isTable = view === "table";
  // Вибирати зручніше в картках: на час вибору телефон показує їх.
  const isPhoneTable = phoneView === "table" && !selecting;

  if (items.length === 0) return <>{empty}</>;

  function showMore() {
    setError(null);
    startTransition(async () => {
      const result = await loadMore({
        dateFrom: filters.dateFrom || undefined,
        dateTo: filters.dateTo || undefined,
        statuses: filters.status ? [filters.status] : undefined,
        managerId: filters.managerId || undefined,
        deliveryMethod: filters.deliveryMethod || undefined,
        locationId,
        search: filters.search || undefined,
        offset: items.length,
      });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      // Між запитами могли додати замовлення і зсунути список: однакових не дублюємо.
      setItems((current) => {
        const seen = new Set(current.map((item) => item.id));
        return [...current, ...result.page.items.filter((item) => !seen.has(item.id))];
      });
      setHasMore(result.page.hasMore);
    });
  }

  const targetOf = (order: OrderListItem) => bulk?.targets[order.status] ?? null;
  const selectable = items.filter((order) => targetOf(order) !== null);
  const chosen = items.filter((order) => selected.includes(order.id) && targetOf(order) !== null);
  // По кнопці на кожен крок, що є серед обраних: власник може одним рухом і підтвердити чернетки,
  // і позначити запакованими вже підтверджені.
  const actions = (Object.keys(FORWARD_BUTTON_LABELS) as OrderStatus[])
    .map((to) => {
      const orders = chosen.filter((order) => targetOf(order) === to);
      const methods = orders.map((order) => order.deliveryMethod);
      return { to, label: bulkForwardLabel(to, methods) ?? to, count: orders.length };
    })
    .filter((action) => action.count > 0);

  const hasBulkButton = canSelectOrders(items, bulk) || (Boolean(bulk) && selecting);

  function toggleSelecting() {
    setSelecting((current) => !current);
    setSelected([]);
    setNotice(null);
  }

  function toggle(id: string) {
    setNotice(null);
    setSelected((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  }

  function runBulk(to: string) {
    if (!bulk) return;
    const ids = chosen.filter((order) => targetOf(order) === to).map((order) => order.id);
    setNotice(null);
    setRunningTo(to);
    startRun(async () => {
      const result = await bulk.action({ ids, to });
      setRunningTo(null);
      if (!result.ok) {
        setNotice(<Notification variant="error">{result.message}</Notification>);
        return;
      }
      // Список не оновлюється сам після дії (він тримає довантажені замовлення), тож статуси
      // виправляємо тут, за відповіддю сервера.
      const statusById = new Map(result.done.map((item) => [item.id, item.status]));
      setItems((current) =>
        current.map((order) =>
          statusById.has(order.id) ? { ...order, status: statusById.get(order.id)! } : order,
        ),
      );
      // Змінені знімаємо з вибору; ті, що не пройшли, лишаються обраними, щоб було видно, які саме.
      setSelected((current) => current.filter((id) => !statusById.has(id)));
      const byId = new Map(items.map((order) => [order.id, order]));
      const lines = result.failed.map((item) => {
        const order = byId.get(item.id);
        const who = [`№ ${order?.number ?? "—"}`, order?.clientName].filter(Boolean).join(" ");
        return `${who}: ${item.message}`;
      });
      const doneMethods = result.done.flatMap((item) => {
        const order = byId.get(item.id);
        return order ? [order.deliveryMethod] : [];
      });
      const doneText = `${bulkDoneLabel(to as OrderStatus, doneMethods) ?? "Змінено"}: ${result.done.length}`;
      setNotice(
        <Notification
          variant={lines.length === 0 ? "success" : result.done.length === 0 ? "error" : "warning"}
          title={result.done.length > 0 ? doneText : "Не вдалося змінити статус"}
        >
          {lines.length > 0 ? (
            <ul className="flex flex-col gap-1">
              {lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : null}
        </Notification>,
      );
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {selecting ? (
        <Text variant="muted">
          Обрати можна замовлення, які ви можете перевести на наступний крок.
        </Text>
      ) : null}
      {/* Вибір і перемикач вигляду в рядку вкладок над пошуком, як у прототипі (D324). */}
      <SlotPortal id={ORDERS_PHONE_CONTROLS_ID}>
        <ViewSwitch views={["table", "cards"]} value={phoneView} onChange={setPhoneView} isPhone />
      </SlotPortal>
      {/* На телефоні вибір у меню «⋯» шапки: рядок вкладок там лише для вкладок (D346). */}
      {hasBulkButton ? (
        <PageMenu>
          <MainButton
            variant="outline"
            fullWidth
            onClick={toggleSelecting}
            disabled={isRunning}
            data-closes-menu
          >
            {selecting ? "Скасувати вибір" : "Обрати замовлення"}
          </MainButton>
        </PageMenu>
      ) : null}
      <SlotPortal id={ORDERS_CONTROLS_ID}>
        {hasBulkButton ? (
          <MainButton
            variant="outline"
            size="sm"
            fullWidth={false}
            onClick={toggleSelecting}
            disabled={isRunning}
          >
            {selecting ? "Скасувати вибір" : "Обрати замовлення"}
          </MainButton>
        ) : null}
        <ViewSwitch views={["table", "cards"]} value={view} onChange={setView} />
      </SlotPortal>
      {isTable ? (
        <div className="hidden md:block">
          <OrdersTable
            orders={items}
            dayTotals={dayTotals}
            selection={
              selecting
                ? {
                    isChecked: (order) => selected.includes(order.id),
                    isDisabled: (order) => targetOf(order) === null || isRunning,
                    onToggle: (order) => toggle(order.id),
                  }
                : undefined
            }
          />
        </div>
      ) : null}
      {isPhoneTable ? (
        <div className="md:hidden">
          <OrdersByDay orders={items} dayTotals={dayTotals}>
            {(day) => <OrdersMobileTable orders={day} />}
          </OrdersByDay>
        </div>
      ) : null}
      <div className={cn(isPhoneTable && "max-md:hidden", isTable && "md:hidden")}>
        <OrdersByDay orders={items} dayTotals={dayTotals}>
          {(day) => (
            <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {day.map((order) => (
                <OrderListRow
                  key={order.id}
                  order={order}
                  // Картки стоять під заголовком свого дня (D346): дата в картці зайва.
                  showDate={false}
                  selection={
                    selecting
                      ? {
                          checked: selected.includes(order.id),
                          disabled: targetOf(order) === null || isRunning,
                          onChange: () => toggle(order.id),
                        }
                      : undefined
                  }
                />
              ))}
            </ul>
          )}
        </OrdersByDay>
      </div>
      {error ? <Notification variant="error">{error}</Notification> : null}
      {hasMore ? <LoadMoreButton onClick={showMore} isLoading={isPending} /> : null}
      {selecting ? (
        <OrdersBulkBar
          selectedCount={chosen.length}
          notice={notice}
          actions={actions}
          runningTo={runningTo}
          onAction={runBulk}
          onSelectAll={() => {
            setNotice(null);
            setSelected(selectable.map((order) => order.id));
          }}
          onClear={() => {
            setNotice(null);
            setSelected([]);
          }}
          onCancel={toggleSelecting}
        />
      ) : null}
    </div>
  );
}
