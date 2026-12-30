"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { parseBoxCode } from "@/server/box-rules";
import type { BoxIssueOrder } from "@/server/boxes";
import { cn } from "@/utils/cn";
import {
  flushQueue,
  newQueueItem,
  retryItem,
  singleFlight,
  summarizeQueue,
  type QueueItem,
  type QueueStore,
  type SendBatch,
  type SendOutcome,
} from "@/utils/scanQueue";
import { unlockSound } from "@/utils/sound";
import { openScanStores, type ScanMetaStore } from "@/utils/scanQueueDb";
import {
  counterLabel,
  entryFromOutcome,
  isRepeatScan,
  nextStepHint,
  pushEntry,
  type ScanEntry,
  type ScanMode,
} from "@/utils/scanSession";
import MainButton from "../shared/buttons/MainButton";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import CustomizedSelect from "../shared/customizedSelect/CustomizedSelect";
import { useIsInRouteModal } from "../shared/modal/modalContext";
import { useRouteModalApi } from "../shared/modal/RouteModalProvider";
import Notification from "../shared/notification/Notification";
import Text from "../shared/texts/Text";
import { scanSignal } from "./scanSignal";
import Tag from "@/components/shared/chips/Tag";
import ChoiceGroup from "@/components/shared/customizedInput/ChoiceGroup";

/** Черга в пам'яті, якщо IndexedDB недоступний (приватний режим): працює, доки сторінка відкрита. */
function memoryQueue(): QueueStore {
  const items = new Map<string, QueueItem>();
  return {
    all: async () => [...items.values()],
    put: async (item) => void items.set(item.queueId, item),
    remove: async (id) => void items.delete(id),
  };
}

/** Відправка пакета на сервер. Будь-яка відповідь не 2xx це «не вдалося»: скани лишаються в черзі. */
const sendBatch: SendBatch = async (items) => {
  const response = await fetch("/api/boxes/events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      events: items.map((item) => ({
        code: item.code,
        action: item.action,
        orderId: item.orderId ?? undefined,
        occurredAt: item.occurredAt,
        deviceQueueId: item.queueId,
      })),
    }),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = (await response.json()) as { results: SendOutcome[] };
  return data.results;
};

/** Відповідь `/api/boxes/orders`; вона ж лежить у телефоні для роботи без мережі. */
type OrdersResponse = {
  date: string;
  orders: BoxIssueOrder[];
  canCreateBoxes?: boolean;
  /** Місто з шапки CRM (D380). */
  location?: { label: string; isAll: boolean };
};

type OrdersSource = "live" | "cached" | "none";

const MODE_LABELS: Record<ScanMode, string> = {
  issue: "Видача",
  return: "Повернення",
  find: "Знайдено",
};

/** Відповідь сервера на код, якого немає в реєстрі (`recordBoxEvent`). */
const BOX_NOT_FOUND = "Бокс не знайдено.";

/** Рядок про один скан: код і відповідь сервера. */
function ScanEntryRow({ entry, canCreateBoxes }: { entry: ScanEntry; canCreateBoxes: boolean }) {
  return (
    <Notification
      variant={entry.result === "ok" ? "success" : entry.result === "warning" ? "warning" : "error"}
    >
      <strong>{entry.code}</strong>: {entry.message}
      {canCreateBoxes && entry.message === BOX_NOT_FOUND ? (
        <>
          {" "}
          <Link
            href="/boxes/new"
            className="inline-flex min-h-11 items-center font-semibold text-blue underline"
          >
            Створити нові бокси
          </Link>
        </>
      ) : null}
    </Notification>
  );
}

/**
 * Сканер боксів (B9, ТЗ 6.7, §9, D107, D110, D112): режим «Видача» чи «Повернення», камера (дозвіл
 * питається за натисканням), ручний ввід коду, рядок про кожен скан і лічильник «3 з 4». Кожен
 * скан спершу пишеться в чергу на телефоні, потім летить на сервер: без зв'язку він лишається в
 * черзі й відправляється сам, коли зв'язок з'явиться. Останній скан, підказка «що далі» і
 * «Завершити» стоять одразу під камерою (D379), попередні скани внизу. Відкритий із замовлення
 * сканер лише видає бокси до нього (D456): без режимів і вибору замовлення, камера вгорі.
 */
export default function BoxScanner({
  isForOrder: isOpenedForOrder = false,
}: {
  /** Вікно відкрито із замовлення: зайве не з'являється й на мить, поки список вантажиться. */
  isForOrder?: boolean;
}) {
  const [isForOrder, setIsForOrder] = useState(isOpenedForOrder);
  const [mode, setMode] = useState<ScanMode>("issue");
  const [orders, setOrders] = useState<BoxIssueOrder[]>([]);
  const [ordersSource, setOrdersSource] = useState<OrdersSource>("none");
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [orderId, setOrderId] = useState("");
  const [issued, setIssued] = useState<Record<string, number>>({});
  const [entries, setEntries] = useState<ScanEntry[]>([]);
  const [queueItems, setQueueItems] = useState<QueueItem[]>([]);
  const [online, setOnline] = useState(true);
  const [manual, setManual] = useState("");
  const [camera, setCamera] = useState<"off" | "on" | "error">("off");
  const [flash, setFlash] = useState<"ok" | "error" | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [storageWarning, setStorageWarning] = useState(false);
  const [canCreateBoxes, setCanCreateBoxes] = useState(false);
  const [location, setLocation] = useState<OrdersResponse["location"]>();

  const router = useRouter();
  const routeModal = useRouteModalApi();
  const isInRouteModal = useIsInRouteModal();

  const videoRef = useRef<HTMLVideoElement>(null);
  const resultRef = useRef<HTMLElement>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const lastRef = useRef<{ code: string; at: number } | null>(null);
  const storeRef = useRef<{ queue: QueueStore; meta: ScanMetaStore | null } | null>(null);
  const readyRef = useRef<Promise<void> | null>(null);
  // Режим і замовлення читає колбек камери, який створюється один раз: тому в посиланні.
  const stateRef = useRef({ mode, orderId });
  useEffect(() => {
    stateRef.current = { mode, orderId };
  }, [mode, orderId]);
  const orderOfScan = useRef(new Map<string, string>());

  const summary = summarizeQueue(queueItems);
  const order = orders.find((o) => o.id === orderId) ?? null;

  const refreshQueue = useCallback(async () => {
    const store = storeRef.current;
    if (store) setQueueItems(await store.queue.all());
  }, []);

  /** Відправляє чергу й оновлює рядки скану відповідями сервера. */
  const sendQueue = useCallback(async () => {
    const store = storeRef.current;
    if (!store) return;
    setSyncing(true);
    try {
      const { outcomes } = await flushQueue(store.queue, sendBatch);
      for (const outcome of outcomes) {
        const queueId = outcome.queueId ?? "";
        setEntries((list) =>
          list.map((entry) => (entry.id === queueId ? entryFromOutcome(queueId, outcome) : entry)),
        );
        if (outcome.result === "error") {
          // Скан не прийнято: знімаємо його з лічильника замовлення.
          const failedOrder = orderOfScan.current.get(queueId);
          if (failedOrder)
            setIssued((map) => ({
              ...map,
              [failedOrder]: Math.max(0, (map[failedOrder] ?? 1) - 1),
            }));
        }
        orderOfScan.current.delete(queueId);
      }
      // Скан прочитано, але сервер його не прийняв: на екран можуть і не дивитись (D394).
      if (outcomes.some((outcome) => outcome.result === "error")) {
        scanSignal("error");
        setFlash("error");
      }
    } finally {
      setSyncing(false);
      await refreshQueue();
    }
  }, [refreshQueue]);
  const [flight] = useState(singleFlight);
  const sync = useCallback(() => flight(sendQueue), [flight, sendQueue]);

  // Сховище, список замовлень і мережа.
  useEffect(() => {
    let cancelled = false;
    readyRef.current = (async () => {
      setOnline(navigator.onLine);
      try {
        const stores = await openScanStores();
        storeRef.current = { queue: stores.queue, meta: stores.meta };
      } catch {
        storeRef.current = { queue: memoryQueue(), meta: null };
        setStorageWarning(true);
      }
      if (cancelled) return;
      await refreshQueue();

      let fresh: BoxIssueOrder[] | null = null;
      try {
        const response = await fetch("/api/boxes/orders");
        if (response.ok) {
          const data = (await response.json()) as OrdersResponse;
          fresh = data.orders;
          setCanCreateBoxes(data.canCreateBoxes === true);
          setLocation(data.location);
          await storeRef.current.meta?.set("orders", data);
        }
      } catch {
        // Без зв'язку візьмемо збережений список.
      }
      if (cancelled) return;
      let list = fresh;
      let source: OrdersSource = fresh ? "live" : "none";
      if (!list) {
        const cached = await storeRef.current.meta?.get<OrdersResponse>("orders");
        if (cached) {
          list = cached.orders;
          source = "cached";
          setCanCreateBoxes(cached.canCreateBoxes === true);
          setLocation(cached.location);
        }
      }
      setOrders(list ?? []);
      setOrdersSource(source);
      setIssued(Object.fromEntries((list ?? []).map((o) => [o.id, o.issued])));
      const requested = new URLSearchParams(window.location.search).get("order");
      // Замовлення немає в списку (інше місто чи день): лишається звичайний сканер із вибором.
      const isFound = Boolean(requested && list?.some((o) => o.id === requested));
      if (requested && isFound) setOrderId(requested);
      setIsForOrder(isFound);
      setOrdersLoading(false);
      void sync();
    })();

    const goOnline = () => {
      setOnline(true);
      void sync();
    };
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    // Запасна спроба, якщо подія «online» не прийшла (слабкий сигнал).
    const timer = setInterval(() => void sync(), 30_000);
    return () => {
      cancelled = true;
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
      clearInterval(timer);
    };
  }, [refreshQueue, sync]);

  // Сканер закрили (вікно, перехід в інший розділ): камера вимикається разом із ним (D321).
  useEffect(() => () => stopRef.current?.(), []);

  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(null), 400);
    return () => clearTimeout(timer);
  }, [flash]);

  useEffect(() => () => stopRef.current?.(), []);

  const submit = useCallback(
    async (raw: string) => {
      const code = parseBoxCode(raw);
      const now = Date.now();
      const fail = (message: string, shown = code ?? raw.slice(0, 20)) => {
        scanSignal("error");
        setFlash("error");
        setEntries((list) =>
          pushEntry(list, { id: `e${now}`, code: shown, result: "error", message }),
        );
      };
      if (!code) return fail("Це не наклейка IceLab.");
      if (isRepeatScan(lastRef.current, code, now)) return;
      lastRef.current = { code, at: now };
      const { mode: currentMode, orderId: currentOrder } = stateRef.current;
      if (currentMode === "issue" && !currentOrder) return fail("Спершу оберіть замовлення.");
      await readyRef.current;
      const store = storeRef.current;
      if (!store) return fail("Сховище скану не готове. Повторіть.");

      const item = newQueueItem(
        { code, action: currentMode, orderId: currentMode === "issue" ? currentOrder : null },
        new Date(now),
        crypto.randomUUID(),
      );
      // Спершу на телефон, потім на сервер: скан не губиться, навіть якщо зв'язок зникне.
      await store.queue.put(item);
      scanSignal("ok");
      setFlash("ok");
      setEntries((list) =>
        pushEntry(list, {
          id: item.queueId,
          code,
          result: "ok",
          message: "Збережено, відправляємо…",
        }),
      );
      if (currentMode === "issue") {
        orderOfScan.current.set(item.queueId, currentOrder);
        setIssued((map) => ({ ...map, [currentOrder]: (map[currentOrder] ?? 0) + 1 }));
      }
      await refreshQueue();
      if (navigator.onLine) await sync();
      else {
        setEntries((list) =>
          list.map((entry) =>
            entry.id === item.queueId
              ? { ...entry, message: "Збережено, у черзі. Відправиться, коли буде зв'язок." }
              : entry,
          ),
        );
      }
    },
    [refreshQueue, sync],
  );

  async function startCamera() {
    // Просто в натисканні, до завантаження камери: інакше iPhone лишить сканер без звуку.
    unlockSound();
    try {
      // Бібліотека велика: вантажимо її лише тоді, коли камеру справді вмикають (D110).
      const { BrowserQRCodeReader } = await import("@zxing/browser");
      const reader = new BrowserQRCodeReader();
      const controls = await reader.decodeFromVideoDevice(
        undefined,
        videoRef.current!,
        (result) => {
          if (result) void submit(result.getText());
        },
      );
      stopRef.current = () => controls.stop();
      setCamera("on");
    } catch {
      setCamera("error");
    }
  }

  function stopCamera() {
    stopRef.current?.();
    stopRef.current = null;
    setCamera("off");
  }

  /** Скани вже записано: лишається вимкнути камеру й закрити вікно (на окремій сторінці на головну). */
  function finish() {
    stopCamera();
    if (isInRouteModal && routeModal) routeModal.close();
    else router.push("/");
  }

  const [lastEntry, ...previousEntries] = entries;
  const lastEntryId = lastEntry?.id;
  // На телефоні місце під камерою нижче краю екрана: новий скан підтягує результат у видиму частину.
  useEffect(() => {
    if (lastEntryId) resultRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [lastEntryId]);

  const attention = queueItems.filter((item) => item.state === "attention");

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h1 className="text-h1 text-navy">{isForOrder ? "Сканування боксів" : "Сканер боксів"}</h1>
        {isForOrder ? null : (
          <div className="flex flex-wrap items-center gap-x-4">
            <Link
              href="/boxes/returns"
              className="inline-flex min-h-11 items-center text-body font-semibold text-blue"
            >
              Чекають на пошті
            </Link>
            <Link
              href="/boxes"
              className="inline-flex min-h-11 items-center text-body font-semibold text-blue"
            >
              До реєстру
            </Link>
          </div>
        )}
      </div>

      {/* Із замовлення рядок з'являється, лише коли є що відправити; без мережі є попередження. */}
      <div className="flex flex-wrap items-center gap-3 empty:hidden">
        {isForOrder ? null : (
          <>
            <Tag variant={online ? "green" : "amber"}>{online ? "Є зв'язок" : "Немає зв'язку"}</Tag>
            {mode === "issue" && location ? <Tag variant="blue">{location.label}</Tag> : null}
          </>
        )}
        {summary.pending > 0 ? (
          <>
            <Text variant="label">Не відправлено: {summary.pending}</Text>
            <MainButton
              fullWidth={false}
              size="sm"
              variant="outline"
              onClick={() => void sync()}
              isLoading={syncing}
              loadingText="Відправляємо…"
            >
              Відправити зараз
            </MainButton>
          </>
        ) : null}
      </div>

      {!online ? (
        <Notification variant="warning">
          Немає зв&apos;язку. Скани зберігаються на телефоні й відправляться самі, коли він
          з&apos;явиться. Не закривайте застосунок, доки є «Не відправлено».
        </Notification>
      ) : null}
      {storageWarning ? (
        <Notification variant="warning">
          Телефон не дає зберігати скани надовго. Тримайте сторінку відкритою, доки скани не
          відправлені.
        </Notification>
      ) : null}

      {/* Кнопки за шириною підпису: на вузькому телефоні «Повернення» не вміщається в третину. */}
      {isForOrder ? null : (
        <ChoiceGroup
          name="scanMode"
          label="Режим"
          isLabelHidden
          size="lg"
          options={(["issue", "return", "find"] as const).map((value) => ({
            value,
            label: MODE_LABELS[value],
          }))}
          value={mode}
          onChange={(value) => setMode(value as typeof mode)}
        />
      )}

      {mode === "issue" ? (
        ordersLoading ? (
          <Text variant="muted">Завантажуємо замовлення…</Text>
        ) : orders.length === 0 ? (
          <Notification variant="info">
            {ordersSource === "none" && !online
              ? "Немає зв'язку, а збереженого списку замовлень немає. Видача стане можливою, коли зв'язок з'явиться."
              : "На сьогодні немає підтверджених чи запакованих замовлень. Видача можлива лише до них."}
          </Notification>
        ) : (
          <>
            {ordersSource === "cached" ? (
              <Notification variant="info">
                Показано збережений список замовлень: зв&apos;язку немає.
              </Notification>
            ) : null}
            {isForOrder && order ? (
              <Text className="font-semibold">
                № {order.number ?? "—"} · {order.clientName}
              </Text>
            ) : (
              <CustomizedSelect
                name="order"
                label="Замовлення"
                options={[
                  { value: "", label: "Оберіть замовлення" },
                  ...orders.map((o) => ({
                    value: o.id,
                    label: `№ ${o.number ?? "—"} · ${o.clientName}${location?.isAll && o.locationName ? ` · ${o.locationName}` : ""}${o.needed ? ` · ${counterLabel(issued[o.id] ?? 0, o.needed)}` : ""}`,
                  })),
                ]}
                value={orderId}
                onChange={(event) => setOrderId(event.target.value)}
              />
            )}
          </>
        )
      ) : mode === "return" ? (
        <Text variant="muted">Скануйте бокс, який привіз клієнт: систему сама знайде клієнта.</Text>
      ) : (
        <Text variant="muted">Скануйте бокс, що числився втраченим: він повернеться на склад.</Text>
      )}

      {mode === "issue" && order ? (
        <div className="flex flex-wrap items-baseline gap-x-2">
          <Text variant="label">Видано боксів:</Text>
          <Text
            variant="kpi"
            className={cn(
              order.needed > 0 &&
                (issued[order.id] ?? 0) >= order.needed &&
                "text-status-packed-text",
            )}
          >
            {counterLabel(issued[order.id] ?? 0, order.needed)}
          </Text>
        </div>
      ) : null}

      <div
        className={cn(
          "overflow-hidden rounded-card border-4 bg-navy transition",
          flash === "ok"
            ? "border-status-packed-text"
            : flash === "error"
              ? "border-red-error"
              : "border-transparent",
        )}
      >
        <video
          ref={videoRef}
          className={cn("aspect-video w-full object-cover", camera !== "on" && "hidden")}
          muted
          playsInline
        />
        {camera !== "on" ? (
          <div className="flex aspect-video items-center justify-center p-4 text-center">
            <Text className="text-white">
              {camera === "error"
                ? "Камеру не вдалося увімкнути. Дозвольте доступ у налаштуваннях або введіть код вручну."
                : "Камера вимкнена"}
            </Text>
          </div>
        ) : null}
      </div>
      <section
        ref={resultRef}
        aria-label="Останній скан"
        aria-live="polite"
        className={cn("flex scroll-my-4 flex-col gap-3", !lastEntry && "hidden")}
      >
        {lastEntry ? (
          <>
            <ScanEntryRow entry={lastEntry} canCreateBoxes={canCreateBoxes} />
            {summary.pending === 0 && lastEntry.result !== "error" ? (
              <Text variant="muted">
                {nextStepHint(
                  mode === "issue" && order
                    ? { issued: issued[order.id] ?? 0, needed: order.needed }
                    : null,
                )}
              </Text>
            ) : null}
            {/* Окрема сторінка без мережі нікуди не перейде: там лишається «Вимкнути камеру». */}
            {isInRouteModal || online ? (
              <MainButton onClick={finish} disabled={summary.pending > 0}>
                Завершити
              </MainButton>
            ) : null}
          </>
        ) : null}
      </section>
      <MainButton
        variant={camera === "on" ? "outline" : "fill"}
        onClick={camera === "on" ? stopCamera : startCamera}
      >
        {camera === "on" ? "Вимкнути камеру" : "Увімкнути камеру"}
      </MainButton>

      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          unlockSound();
          if (manual.trim()) void submit(manual);
          setManual("");
        }}
      >
        <CustomizedInput
          name="manualCode"
          label="Код вручну"
          autoComplete="off"
          autoCapitalize="characters"
          placeholder="K-0012"
          value={manual}
          onChange={(event) => setManual(event.target.value)}
          hint="Якщо камера не читає наклейку."
        />
        <MainButton type="submit" variant="outline">
          Записати
        </MainButton>
      </form>

      {attention.length > 0 ? (
        <section aria-label="Потребують уваги" className="flex flex-col gap-2">
          <Text variant="label">Потребують уваги</Text>
          {attention.map((item) => (
            <Notification key={item.queueId} variant="error">
              {/* Усередині абзацу Notification лише рядкові теги (блоковий тег у p ламає гідратацію). */}
              <span className="flex flex-col gap-2">
                <span>
                  <strong>{item.code}</strong>: {item.message}
                </span>
                <span className="flex gap-2">
                  <MainButton
                    fullWidth={false}
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      const store = storeRef.current;
                      if (!store) return;
                      await retryItem(store.queue, item.queueId);
                      await refreshQueue();
                      void sync();
                    }}
                  >
                    Повторити
                  </MainButton>
                  <MainButton
                    fullWidth={false}
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      await storeRef.current?.queue.remove(item.queueId);
                      await refreshQueue();
                    }}
                  >
                    Видалити
                  </MainButton>
                </span>
              </span>
            </Notification>
          ))}
        </section>
      ) : null}

      {previousEntries.length > 0 ? (
        <section aria-label="Попередні скани" className="flex flex-col gap-2">
          <Text variant="label">Попередні скани</Text>
          {previousEntries.map((entry) => (
            <ScanEntryRow key={entry.id} entry={entry} canCreateBoxes={canCreateBoxes} />
          ))}
        </section>
      ) : null}
    </div>
  );
}
