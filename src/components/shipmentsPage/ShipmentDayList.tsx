"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ShipmentStepResult } from "@/app/(app)/shipments/actions";
import type { ScanSheetView } from "@/server/np/scan-sheets";
import type { ShipmentDayRow } from "@/server/np/shipment-day";
import ButtonLink from "../shared/buttons/ButtonLink";
import CopyValueButton from "../shared/buttons/CopyValueButton";
import ListIcon from "../shared/icons/ListIcon";
import MainButton from "../shared/buttons/MainButton";
import CheckboxMark from "../shared/customizedInput/CheckboxMark";
import ParcelIcon from "../shared/icons/ParcelIcon";
import RowItem from "../shared/rowList/RowItem";
import RowList from "../shared/rowList/RowList";
import RowMenu, { type RowMenuItem } from "../shared/rowList/RowMenu";
import OrdersIcon from "../shared/icons/OrdersIcon";
import PencilIcon from "../shared/icons/PencilIcon";
import StatPills from "../shared/chips/StatPills";
import DownloadIcon from "../shared/icons/DownloadIcon";
import TickIcon from "../shared/icons/TickIcon";
import StepStrip from "../shared/steps/StepStrip";
import { NP_PAYER_LABELS, payersText, ttnChangesText } from "@/constants/np";
import { todayIso } from "@/utils/isoDate";
import { pluralUk } from "@/utils/plural";
import Tag, { type TagVariant } from "../shared/chips/Tag";
import Notification from "../shared/notification/Notification";
import Text from "../shared/texts/Text";
import Modal from "../shared/modal/Modal";
import ModalButton from "../shared/modal/ModalButton";
import CloseIcon from "../shared/icons/CloseIcon";
import DeleteShipmentForm from "./DeleteShipmentForm";
import RecipientForm from "./RecipientForm";
import type { ShipmentDayActions } from "./shipmentTypes";

/** Місце в рядку дій для перемикача вигляду списку (D328). */
const SHIPMENTS_CONTROLS_ID = "shipments-list-controls";

/** Скільки замовлень створюємо одночасно (ТЗ 8.4: не більше двох). */
const CONCURRENCY = 2;

interface ShipmentDayListProps {
  rows: ShipmentDayRow[];
  actions: ShipmentDayActions;
  /** День екрана: з нього збирається реєстр відправлень (D366). */
  date: string;
  /** Реєстри відправлень цього дня (D366). */
  scanSheets?: ScanSheetView[];
}

/** Завантажує PDF реєстру файлом, без нової вкладки (D320). */
function downloadScanSheet(id: string) {
  const link = document.createElement("a");
  link.href = `/api/scan-sheets/${id}/pdf`;
  link.download = "";
  link.click();
}

/**
 * Список замовлень Нової Пошти на день з галочками. «Створити ТТН для обраних» веде чергу сам: по
 * одному замовленню на запит, двоє одночасно, зі смугою прогресу; помилка одного не зупиняє решту.
 * Підтвердження «Створити N ТТН» і результат «Готово: створено N ТТН» вікнами, як у прототипі
 * (D321); у вікні результату «Стікери одним PDF». Рядок, де ТТН не створиться, має мітку «Потрібна
 * дія» й кнопку «Виправити»: у вікні пояснення, «Дані отримувача» й «Підібрати адресу» (D343).
 * У рядках із ТТН галочка обирає стікери для друку одним файлом; без вибору друкуються всі (D455).
 */
export default function ShipmentDayList({
  rows,
  actions,
  date,
  scanSheets = [],
}: ShipmentDayListProps) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Стікери для друку (D455): окремо від вибору для створення, за накладною, а не замовленням. Якщо
  // ТТН видалили, рядок не лишиться обраним для створення нової.
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [isRunning, setIsRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [results, setResults] = useState<ShipmentStepResult[]>([]);
  // Підтвердження «Створити N ТТН» і результат «Готово: створено N ТТН» вікнами (D321).
  const [dialog, setDialog] = useState<"none" | "confirm" | "result">("none");
  const [stickerState, setStickerState] = useState<
    | { status: "idle" }
    | { status: "loading"; done: number; total: number }
    | { status: "error"; message: string }
  >({ status: "idle" });

  const [scanSheetState, setScanSheetState] = useState<
    | { status: "idle" }
    | { status: "loading" }
    | { status: "done"; numbers: string[]; errors: string[] }
    | { status: "error"; message: string }
  >({ status: "idle" });

  const selectable = rows.filter((row) => row.selectable);
  // ТТН для нового реєстру (D366): створені, ще не передані й без реєстру.
  const scanSheetReady = rows.filter((row) => row.shipment?.readyForScanSheet).length;
  const byId = new Map(rows.map((row) => [row.orderId, row]));
  // Накладні, для яких можна завантажити стікер: уже створені (з бази) і щойно створені.
  const stickerIds = [
    ...new Set([
      ...rows.filter((row) => row.shipment?.ttnNumber).map((row) => row.shipment!.id),
      ...results.flatMap((result) => (result.ok ? [result.shipmentId] : [])),
    ]),
  ];

  const printable = rows.flatMap((row) => (row.shipment?.ttnNumber ? [row.shipment.id] : []));
  const pickedIds = printable.filter((id) => picked.has(id));
  const isAllPicked = pickedIds.length === printable.length;

  const withToggled = (current: Set<string>, id: string, isOn: boolean) => {
    const next = new Set(current);
    if (isOn) next.add(id);
    else next.delete(id);
    return next;
  };
  const toggle = (orderId: string, isOn: boolean) =>
    setSelected((current) => withToggled(current, orderId, isOn));
  const togglePicked = (shipmentId: string, isOn: boolean) =>
    setPicked((current) => withToggled(current, shipmentId, isOn));

  async function run() {
    const queue = [...selected].filter((id) => byId.get(id)?.selectable);
    if (queue.length === 0 || isRunning) return;
    setIsRunning(true);
    setResults([]);
    setProgress({ done: 0, total: queue.length });
    const collected: ShipmentStepResult[] = [];
    let next = 0;
    const worker = async () => {
      while (next < queue.length) {
        const orderId = queue[next++]!;
        let result: ShipmentStepResult;
        try {
          result = await actions.createStep(orderId);
        } catch {
          result = { ok: false, orderId, message: "Немає зв'язку із сервером. Спробуйте ще раз." };
        }
        collected.push(result);
        setResults([...collected]);
        setProgress((current) => ({ ...current, done: current.done + 1 }));
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
    setSelected(new Set());
    setIsRunning(false);
    setDialog("result");
    router.refresh();
  }

  async function downloadStickers(ids: readonly string[]) {
    setStickerState({ status: "loading", done: 0, total: ids.length });
    try {
      // Бібліотеку склеювання вантажимо лише тут, щоб не обтяжувати решту застосунку.
      const { PDFDocument } = await import("pdf-lib");
      const merged = await PDFDocument.create();
      let index = 0;
      let done = 0;
      const worker = async () => {
        while (index < ids.length) {
          const position = index++;
          const response = await fetch(`/api/shipments/${ids[position]}/sticker`);
          if (!response.ok) throw new Error(await response.text());
          pages[position] = new Uint8Array(await response.arrayBuffer());
          done += 1;
          setStickerState({ status: "loading", done, total: ids.length });
        }
      };
      const pages: Uint8Array[] = [];
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, ids.length) }, worker));
      for (const bytes of pages) {
        const document = await PDFDocument.load(bytes);
        const copied = await merged.copyPages(document, document.getPageIndices());
        copied.forEach((page) => merged.addPage(page));
      }
      const blob = new Blob([new Uint8Array(await merged.save())], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      // Файлом, без нової вкладки (D320): CRM лишається відкритою, PDF у завантаженнях.
      const link = document.createElement("a");
      link.href = url;
      link.download = `ttn-${todayIso()}.pdf`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setStickerState({ status: "idle" });
    } catch (error) {
      setStickerState({
        status: "error",
        message:
          error instanceof Error && error.message ? error.message : "Не вдалося зібрати стікери.",
      });
    }
  }

  async function createScanSheets() {
    if (!actions.createScanSheets) return;
    setScanSheetState({ status: "loading" });
    try {
      const result = await actions.createScanSheets(date);
      if (!result.ok) {
        setScanSheetState({ status: "error", message: result.message });
        return;
      }
      result.created.forEach((sheet) => downloadScanSheet(sheet.id));
      setScanSheetState({
        status: "done",
        numbers: result.created.map((sheet) => sheet.number),
        errors: result.errors,
      });
      router.refresh();
    } catch {
      setScanSheetState({
        status: "error",
        message: "Немає зв'язку із сервером. Спробуйте ще раз.",
      });
    }
  }

  const selectedPayers = rows.filter((row) => selected.has(row.orderId)).map((row) => row.payer);
  const hasSeveralPayers = new Set(selectedPayers).size > 1;
  const createdCount = results.filter((result) => result.ok).length;
  const failedCount = results.length - createdCount;
  const madeCount = rows.filter((row) => row.shipment?.ttnNumber).length;
  const blockedCount = rows.filter(
    (row) => !row.shipment?.ttnNumber && (row.blockers.length > 0 || row.shipment?.errorText),
  ).length;
  // Поточний крок (D319): обрано щось → створити ТТН; усе готове вже з ТТН → друк стікерів.
  const isPrinting = pickedIds.length > 0 || (selectable.length === 0 && madeCount > 0);
  const step = selected.size > 0 ? 2 : isPrinting ? 3 : 1;
  const stepState = (index: number) =>
    index === step ? ("current" as const) : index < step ? ("done" as const) : undefined;

  return (
    <div className="flex flex-col gap-4">
      <StepStrip
        label="Як створити накладні"
        steps={[
          {
            title: "Позначте замовлення",
            hint: "прапорцем зліва або «Обрати всі»",
            state: stepState(1),
          },
          {
            title: "Створіть ТТН",
            hint: "CRM надішле дані в Нову Пошту",
            state: stepState(2),
          },
          {
            title: "Роздрукуйте стікери",
            hint: "один PDF на всі або обрані",
            state: stepState(3),
          },
        ]}
      />
      <StatPills
        label="Відправки за день"
        items={[
          {
            value: rows.length,
            label: pluralUk(rows.length, ["відправка", "відправки", "відправок"]),
          },
          { value: selectable.length, label: "готові до ТТН" },
          { value: madeCount, label: "з ТТН" },
          { value: blockedCount, label: "потрібна дія", isWarning: true },
        ]}
      />
      {/* Один рядок, як у прототипі (D328): ліворуч вибір, праворуч дії й перемикач вигляду. */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* На телефоні кнопки на всю ширину, як у прототипі (D343). */}
        <div className="flex flex-wrap items-center gap-2.5 empty:hidden max-md:w-full max-md:*:flex-1">
          {selectable.length > 0 ? (
            <MainButton
              variant="outline"
              size="sm"
              fullWidth={false}
              disabled={isRunning}
              onClick={() =>
                setSelected(
                  selected.size === selectable.length
                    ? new Set()
                    : new Set(selectable.map((row) => row.orderId)),
                )
              }
            >
              {selected.size === selectable.length
                ? "Зняти вибір"
                : `Обрати всі готові (${selectable.length})`}
            </MainButton>
          ) : null}
          {printable.length > 1 ? (
            <MainButton
              variant="outline"
              size="sm"
              fullWidth={false}
              disabled={isRunning}
              onClick={() => setPicked(isAllPicked ? new Set() : new Set(printable))}
            >
              {isAllPicked ? "Зняти вибір ТТН" : `Обрати всі ТТН (${printable.length})`}
            </MainButton>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2.5 max-md:w-full max-md:*:flex-1">
          {selected.size > 0 ? (
            <MainButton
              size="sm"
              onClick={() => setDialog("confirm")}
              disabled={isRunning}
              icon={<ParcelIcon className="size-4" />}
              fullWidth={false}
            >
              {`Створити ${selected.size} ТТН`}
            </MainButton>
          ) : null}
          <MainButton
            variant="outline"
            size="sm"
            fullWidth={false}
            icon={<DownloadIcon className="size-4" />}
            disabled={stickerIds.length === 0 || isRunning || stickerState.status === "loading"}
            isLoading={stickerState.status === "loading"}
            loadingText={
              stickerState.status === "loading"
                ? `Стікери ${stickerState.done} з ${stickerState.total}…`
                : undefined
            }
            onClick={() => downloadStickers(pickedIds.length > 0 ? pickedIds : stickerIds)}
          >
            {pickedIds.length > 0
              ? `Стікери обраних (${pickedIds.length})`
              : `Стікери одним PDF (${stickerIds.length})`}
          </MainButton>
          {actions.createScanSheets && scanSheetReady > 0 ? (
            <MainButton
              variant="outline"
              size="sm"
              fullWidth={false}
              icon={<ListIcon className="size-4" />}
              disabled={isRunning || scanSheetState.status === "loading"}
              isLoading={scanSheetState.status === "loading"}
              loadingText="Створюємо реєстр…"
              onClick={createScanSheets}
            >
              {`Створити реєстр (${scanSheetReady})`}
            </MainButton>
          ) : null}
          <div
            id={SHIPMENTS_CONTROLS_ID}
            className="flex items-center empty:hidden max-md:hidden"
          />
        </div>
      </div>
      {stickerState.status === "error" ? (
        <Notification variant="error">{stickerState.message}</Notification>
      ) : null}
      {scanSheetState.status === "error" ? (
        <Notification variant="error">{scanSheetState.message}</Notification>
      ) : null}
      {scanSheetState.status === "done" ? (
        <Notification variant={scanSheetState.errors.length > 0 ? "warning" : "success"}>
          {scanSheetState.numbers.length > 0
            ? `Реєстр ${scanSheetState.numbers.map((number) => `№ ${number}`).join(", ")} створено, PDF у завантаженнях.`
            : "Реєстр не створено."}
          {scanSheetState.errors.length > 0 ? (
            <ul className="mt-2 flex list-disc flex-col gap-1 pl-5">
              {scanSheetState.errors.map((error) => (
                <li key={error}>{error}</li>
              ))}
            </ul>
          ) : null}
        </Notification>
      ) : null}

      <Modal
        isOpen={dialog === "confirm"}
        // Закриття вікна підтвердження не скидає вже відкрите вікно результату.
        onClose={() =>
          isRunning ? undefined : setDialog((open) => (open === "confirm" ? "none" : open))
        }
        title={`Створити ${selected.size || progress.total} ТТН`}
        subtitle={["Нова Пошта", payersText(selectedPayers)].filter(Boolean).join(" · ")}
        footer={
          <>
            <MainButton variant="outline" disabled={isRunning} onClick={() => setDialog("none")}>
              Назад
            </MainButton>
            <MainButton
              icon={<ParcelIcon className="size-5" />}
              onClick={run}
              isLoading={isRunning}
              loadingText={`Створюємо ${progress.done} з ${progress.total}…`}
            >
              {`Створити ${selected.size} ТТН`}
            </MainButton>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Text variant="muted">
            Перевірте дані. Після підтвердження CRM створить накладні в Новій Пошті й підставить
            номери ТТН у замовлення.
          </Text>
          {isRunning ? (
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={progress.total}
              aria-valuenow={progress.done}
              aria-label="Прогрес створення накладних"
              className="h-3 w-full overflow-hidden rounded-full bg-grey-light"
            >
              <div
                className="h-full bg-navy transition-all"
                style={{
                  width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%`,
                }}
              />
            </div>
          ) : null}
          <RowList label="Обрані замовлення" storageKey="ttn-confirm" isSwitchHidden>
            {rows
              .filter((row) => selected.has(row.orderId))
              .map((row) => (
                <RowItem
                  key={row.orderId}
                  avatar={<ParcelIcon className="size-4.5" />}
                  title={row.clientName}
                  code={row.number ? `№ ${row.number}` : undefined}
                  lines={[
                    row.addressText,
                    `${row.weightKg.toLocaleString("uk-UA")} кг, місць ${row.seats}`,
                    ...(hasSeveralPayers
                      ? [`Платник доставки: ${NP_PAYER_LABELS[row.payer].toLowerCase()}`]
                      : []),
                  ]}
                />
              ))}
          </RowList>
        </div>
      </Modal>

      <Modal
        isOpen={dialog === "result"}
        onClose={() => setDialog((open) => (open === "result" ? "none" : open))}
        title={`Готово: створено ${createdCount} ТТН`}
        subtitle={
          failedCount > 0
            ? `${failedCount} ${pluralUk(failedCount, ["помилка", "помилки", "помилок"])}`
            : undefined
        }
        footer={
          <>
            <MainButton variant="outline" onClick={() => setDialog("none")}>
              Готово
            </MainButton>
            {stickerIds.length > 0 ? (
              <MainButton
                icon={<DownloadIcon className="size-5" />}
                disabled={stickerState.status === "loading"}
                isLoading={stickerState.status === "loading"}
                loadingText={
                  stickerState.status === "loading"
                    ? `Стікери ${stickerState.done} з ${stickerState.total}…`
                    : undefined
                }
                onClick={() => downloadStickers(stickerIds)}
              >
                Стікери одним PDF
              </MainButton>
            ) : null}
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <RowList label="Результат" storageKey="ttn-result" isSwitchHidden>
            {results.map((result) => {
              const row = byId.get(result.orderId);
              return (
                <RowItem
                  key={result.orderId}
                  avatar={result.ok ? <TickIcon className="size-4.5" /> : "!"}
                  title={row?.clientName ?? "Замовлення"}
                  code={row?.number ? `№ ${row.number}` : undefined}
                  lines={[
                    result.ok ? (
                      <b key="ttn" className="font-semibold text-navy">
                        ТТН {result.ttnNumber}
                      </b>
                    ) : (
                      result.message
                    ),
                  ]}
                  side={
                    <Tag variant={result.ok ? "green" : "red"}>
                      {result.ok ? "Створено" : "Помилка"}
                    </Tag>
                  }
                />
              );
            })}
          </RowList>
          {stickerState.status === "error" ? (
            <Notification variant="error">{stickerState.message}</Notification>
          ) : null}
          <Text variant="muted">Наступний крок: роздрукувати стікери й наклеїти на коробки.</Text>
        </div>
      </Modal>

      <RowList label="Відправки Новою Поштою" storageKey="ttn" switchSlotId={SHIPMENTS_CONTROLS_ID}>
        {rows.map((row) => {
          const ttn = row.shipment?.ttnNumber;
          const printId = ttn ? row.shipment!.id : null;
          const isReturning =
            row.shipment && ["refused", "returning", "returned"].includes(row.shipment.status);
          const hasError = Boolean(row.shipment?.errorText && !ttn);
          const needsAction = !ttn && (hasError || row.blockers.length > 0);
          // Мітка стану накладної, а не статусу замовлення (D343), як у прототипі.
          const tag: { label: string; variant: TagVariant } = ttn
            ? { label: row.shipment!.statusLabel, variant: isReturning ? "red" : "green" }
            : needsAction
              ? { label: "Потрібна дія", variant: "red" }
              : { label: "Без ТТН", variant: "amber" };
          const problem = hasError ? row.shipment!.errorText : row.blockers[0];
          const menuItems: RowMenuItem[] = [
            { label: "Відкрити замовлення", icon: <OrdersIcon />, href: `/orders/${row.orderId}` },
            ...(row.shipment && ttn
              ? [
                  {
                    label: "Стікер PDF",
                    icon: <DownloadIcon />,
                    href: `/api/shipments/${row.shipment.id}/sticker`,
                  },
                ]
              : []),
            // Лише поки посилку не передали (D130, D393); остаточно вирішує Нова Пошта.
            ...(ttn && row.shipment?.status === "created" && actions.removeShipment
              ? [
                  {
                    label: "Видалити ТТН",
                    icon: <CloseIcon />,
                    isDanger: true,
                    hasSeparator: true,
                    modal: {
                      title: "Видалити ТТН?",
                      subtitle: `${row.clientName} · ТТН ${ttn}`,
                      content: (
                        <DeleteShipmentForm action={actions.removeShipment} orderId={row.orderId} />
                      ),
                    },
                  },
                ]
              : []),
          ];
          return (
            <RowItem
              key={row.orderId}
              href={`/orders/${row.orderId}`}
              isPicked={printId ? picked.has(printId) : selected.has(row.orderId)}
              control={
                row.selectable ? (
                  <CheckboxMark
                    name={`order-${row.orderId}`}
                    aria-label={`Створити ТТН: ${row.clientName}`}
                    checked={selected.has(row.orderId)}
                    disabled={isRunning}
                    onChange={(event) => toggle(row.orderId, event.target.checked)}
                  />
                ) : printId ? (
                  <CheckboxMark
                    name={`sticker-${printId}`}
                    aria-label={`Друкувати стікер: ${row.clientName}, ТТН ${ttn}`}
                    checked={picked.has(printId)}
                    disabled={isRunning}
                    onChange={(event) => togglePicked(printId, event.target.checked)}
                  />
                ) : undefined
              }
              avatar={row.selectable || printId ? undefined : <ParcelIcon className="size-4.5" />}
              title={row.clientName}
              code={row.number ? `№ ${row.number}` : undefined}
              // Куди, вага й місця жирним одним рядком; ТТН або коротко, чому не створиться (D343).
              lines={[
                <b key="where" className="font-semibold text-navy">
                  {row.addressText} · {row.weightKg.toLocaleString("uk-UA")} кг · {row.seats}{" "}
                  {pluralUk(row.seats, ["місце", "місця", "місць"])}
                </b>,
                ...(row.weightLimited
                  ? [<span key="weight">Вагу зменшено до ліміту відділення</span>]
                  : []),
                ...(row.ttnChanges.length > 0
                  ? [
                      <span key="changes" className="text-red-error">
                        {ttnChangesText(row.ttnChanges)}
                      </span>,
                    ]
                  : []),
                ...(ttn
                  ? [
                      <span key="ttn">
                        ТТН <CopyValueButton value={ttn} label="номер ТТН" />
                        {row.shipment?.scanSheetNumber
                          ? ` · реєстр № ${row.shipment.scanSheetNumber}`
                          : null}
                      </span>,
                    ]
                  : []),
                ...(needsAction && problem
                  ? [
                      <span key="problem" className="text-red-error">
                        {problem}
                      </span>,
                    ]
                  : []),
                ...(isReturning
                  ? [
                      <span key="returning" className="text-red-error">
                        Посилка повертається або одержувач відмовився. Зв’яжіться з клієнтом.
                      </span>,
                    ]
                  : []),
              ]}
              side={<Tag variant={tag.variant}>{tag.label}</Tag>}
              action={
                needsAction ? (
                  <ModalButton
                    label="Виправити"
                    title="Що виправити"
                    subtitle={`${row.clientName}${row.number ? ` · № ${row.number}` : ""}`}
                    buttonVariant="fill"
                    buttonSize="sm"
                    icon={<PencilIcon className="size-4" />}
                  >
                    <div className="flex flex-col gap-3">
                      {hasError ? (
                        <Notification variant="error">{row.shipment!.errorText}</Notification>
                      ) : null}
                      {row.blockers.length > 0 ? (
                        <Notification variant={row.needsAddress ? "warning" : "info"}>
                          {row.blockers.length > 1 ? (
                            <ul className="flex list-disc flex-col gap-1 pl-5">
                              {row.blockers.map((blocker) => (
                                <li key={blocker}>{blocker}</li>
                              ))}
                            </ul>
                          ) : (
                            row.blockers[0]
                          )}
                          {row.needsAddress ? (
                            <Link
                              href={`/clients/${row.clientId}?tab=addresses`}
                              className="mt-2 block font-semibold underline"
                            >
                              Підібрати адресу
                            </Link>
                          ) : null}
                        </Notification>
                      ) : null}
                      {row.needsPhone && actions.saveRecipient ? (
                        <RecipientForm action={actions.saveRecipient} row={row} />
                      ) : null}
                    </div>
                  </ModalButton>
                ) : null
              }
              menu={<RowMenu items={menuItems} />}
            />
          );
        })}
      </RowList>

      {scanSheets.length > 0 ? (
        <RowList
          label="Реєстри відправлень"
          storageKey="scan-sheets"
          isSwitchHidden
          heading={<Text variant="label">Реєстри відправлень</Text>}
        >
          {scanSheets.map((sheet) => (
            <RowItem
              key={sheet.id}
              avatar={<ListIcon className="size-4.5" />}
              title={`Реєстр № ${sheet.number}`}
              lines={[`${sheet.locationName} · ${sheet.documentsCount} ТТН`]}
              action={
                <ButtonLink
                  href={`/api/scan-sheets/${sheet.id}/pdf`}
                  isExternal
                  variant="outline"
                  size="sm"
                  icon={<DownloadIcon className="size-4" />}
                >
                  PDF
                </ButtonLink>
              }
            />
          ))}
        </RowList>
      ) : null}
    </div>
  );
}
