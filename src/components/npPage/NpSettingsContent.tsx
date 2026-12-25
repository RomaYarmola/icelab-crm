import { formatDateTime } from "@/utils/formatDate";
import type { UnresolvedAddress } from "@/server/np/addresses";
import type { SyncStatus } from "@/server/np/directories";
import type { TrackingStatus } from "@/server/np/tracking";
import type { NpSettingsView } from "@/server/np/settings";
import ButtonLink from "../shared/buttons/ButtonLink";
import Card from "../shared/cards/Card";
import DetailList from "../shared/detailList/DetailList";
import BoxIcon from "../shared/icons/BoxIcon";
import ChevronIcon from "../shared/icons/ChevronIcon";
import DownloadIcon from "../shared/icons/DownloadIcon";
import PencilIcon from "../shared/icons/PencilIcon";
import PinIcon from "../shared/icons/PinIcon";
import PlusIcon from "../shared/icons/PlusIcon";
import TickIcon from "../shared/icons/TickIcon";
import ModalButton from "../shared/modal/ModalButton";
import Notification from "../shared/notification/Notification";
import Tag from "../shared/chips/Tag";
import Text from "../shared/texts/Text";
import SectionTitle from "../shared/titles/SectionTitle";
import SubTitle from "../shared/titles/SubTitle";
import { ReactNode } from "react";
import { cn } from "@/utils/cn";
import AutoResolve from "./AutoResolve";
import ConnectionCheck from "./ConnectionCheck";
import DirectorySync from "./DirectorySync";
import CabinetSenderPicker from "./CabinetSenderPicker";
import EmptyWeightForm from "./EmptyWeightForm";
import type { NpActions } from "./npTypes";
import SenderForm from "./SenderForm";
import ThirdPartyForm from "./ThirdPartyForm";
import TrackAll from "./TrackAll";

/** «посилка / посилки / посилок» для числа. */
function parcelsWord(count: number) {
  const tens = count % 100;
  const ones = count % 10;
  if (tens >= 11 && tens <= 14) return "посилок";
  if (ones === 1) return "посилка";
  if (ones >= 2 && ones <= 4) return "посилки";
  return "посилок";
}

/** Підпис колонки стану: значок у кружечку й назва. */
function StatusHead({ id, icon, children }: { id: string; icon: ReactNode; children: ReactNode }) {
  return (
    <h3 id={id} className="flex items-center gap-2 text-small font-semibold text-grey-text">
      <span className="grid size-7 place-items-center rounded-full bg-ice text-blue">{icon}</span>
      {children}
    </h3>
  );
}

/** Головний рядок колонки стану з зеленою чи червоною крапкою. */
function StatusValue({ tone, children }: { tone: "ok" | "bad"; children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-lead font-bold text-navy">
      <span
        aria-hidden="true"
        className={cn("size-2 shrink-0 rounded-full", tone === "ok" ? "bg-green" : "bg-red-error")}
      />
      {children}
    </p>
  );
}

interface NpSettingsContentProps {
  view: NpSettingsView;
  sync: SyncStatus;
  unresolved: { total: number; items: UnresolvedAddress[] };
  tracking: TrackingStatus;
  actions: NpActions;
}

/**
 * Екран «Нова Пошта» (B10, ТЗ 6.12): чи є ключ і чи працює з’єднання, відправник кожної локації й
 * вага порожніх боксів. Власник і менеджер (D386). Сам ключ тут не показується і в базі не зберігається.
 */
export default function NpSettingsContent({
  view,
  sync,
  unresolved,
  tracking,
  actions,
}: NpSettingsContentProps) {
  // Що заважає створювати накладні (D319): одна плашка вгорі. Пункт — речення-пояснення, під ним
  // жирна дія «Налаштувати ›» чи «Переглянути ›» до свого блоку (D351), як у прототипі.
  const issues: { href: string; text: string; action: string }[] = [
    ...(view.hasKey
      ? []
      : [
          {
            href: "#np-connection",
            text: "Немає ключа Нової Пошти — накладні не створюються",
            action: "Переглянути",
          },
        ]),
    ...(view.hasKey && view.lastCheck && !view.lastCheck.ok
      ? [
          {
            href: "#np-connection",
            text: "Остання перевірка з’єднання завершилась помилкою",
            action: "Переглянути",
          },
        ]
      : []),
    ...(unresolved.total > 0
      ? [
          {
            href: "#np-addresses",
            text: `Адрес без точного відділення: ${unresolved.total} — ТТН для них не створяться`,
            action: "Переглянути",
          },
        ]
      : []),
    ...view.locations
      .filter((location) => !location.isConfigured)
      .map((location) => ({
        href: "#np-senders",
        text: `Відправника для «${location.name}» не задано — ТТН цієї локації не створяться`,
        action: "Налаштувати",
      })),
    ...view.boxTypes
      .filter((type) => !type.emptyWeightKg)
      .map((type) => ({
        href: "#np-weights-anchor",
        text: `Немає ваги порожнього бокса «${type.name}» — у ТТН піде лише вага льоду`,
        action: "Налаштувати",
      })),
  ];

  return (
    <div className="flex flex-col gap-5">
      {issues.length > 0 ? (
        <Notification variant="warning" title={`Потребує уваги: ${issues.length}`}>
          <ul className="flex flex-col gap-2">
            {issues.map((issue) => (
              <li key={issue.text} className="flex flex-col items-start">
                <span>{issue.text}</span>
                <a
                  href={issue.href}
                  className="inline-flex min-h-11 items-center gap-0.5 font-bold text-navy"
                >
                  {issue.action}
                  <ChevronIcon className="size-4 -rotate-90" />
                </a>
              </li>
            ))}
          </ul>
        </Notification>
      ) : null}
      {/* Три стани в одній картці колонками, як у прототипі (D338). */}
      <Card className="grid gap-0 p-0 md:grid-cols-3 md:divide-x md:divide-grey-border">
        <section
          id="np-connection"
          aria-labelledby="np-connection-title"
          className="flex flex-col gap-2 border-b border-grey-border px-4.5 py-4 md:border-b-0"
        >
          <StatusHead id="np-connection-title" icon={<TickIcon className="size-4" />}>
            З’єднання
          </StatusHead>
          <StatusValue tone={!view.hasKey || view.lastCheck?.ok === false ? "bad" : "ok"}>
            {!view.hasKey
              ? "Ключа немає"
              : view.lastCheck
                ? view.lastCheck.ok
                  ? "Працює"
                  : "Помилка"
                : "Не перевіряли"}
          </StatusValue>
          <Text variant="muted" className="text-small">
            {!view.hasKey
              ? "Додайте NOVA_POSHTA_API_KEY у змінні сервера й перезапустіть застосунок."
              : view.lastCheck
                ? `${view.lastCheck.message} Перевірено ${formatDateTime(new Date(view.lastCheck.at))}.`
                : "Ключ налаштовано, з’єднання ще не перевіряли."}
          </Text>
          <div className="mt-auto">
            <ConnectionCheck action={actions.check} disabled={!view.hasKey} />
          </div>
        </section>

        <section
          aria-labelledby="np-directories"
          className="flex flex-col gap-2 border-b border-grey-border px-4.5 py-4 md:border-b-0"
        >
          <StatusHead id="np-directories" icon={<PinIcon className="size-4" />}>
            Довідники міст і відділень
          </StatusHead>
          <StatusValue tone={sync.lastFinishedAt ? "ok" : "bad"}>
            {`${sync.storedCities.toLocaleString("uk-UA")} міст · ${sync.storedWarehouses.toLocaleString("uk-UA")} відділень`}
          </StatusValue>
          <Text variant="muted" className="text-small">
            {sync.lastFinishedAt
              ? `Оновлено ${formatDateTime(new Date(sync.lastFinishedAt))} · щодоби на бойовій базі`
              : "Ще не завантажували."}
          </Text>
          {sync.phase !== "idle" ? (
            <Notification variant="info">
              Завантаження триває: {sync.phase === "cities" ? "міста" : "відділення"}, сторінка{" "}
              {sync.page}. Натисніть «Оновити», щоб продовжити.
            </Notification>
          ) : null}
          <div className="mt-auto">
            <DirectorySync sync={actions.sync} />
          </div>
        </section>

        <section aria-labelledby="np-tracking" className="flex flex-col gap-2 px-4.5 py-4">
          <StatusHead id="np-tracking" icon={<BoxIcon className="size-4" />}>
            Статуси накладних
          </StatusHead>
          <StatusValue tone="ok">{`${tracking.active} ${parcelsWord(tracking.active)} у дорозі`}</StatusValue>
          <Text variant="muted" className="text-small">
            {tracking.lastFinishedAt
              ? `Перевірено ${formatDateTime(new Date(tracking.lastFinishedAt))} · кожні 15 хв`
              : "Ще не перевіряли · кожні 15 хв на бойовій базі"}
          </Text>
          <div className="mt-auto">
            <TrackAll action={actions.trackAll} disabled={!view.hasKey} />
          </div>
        </section>
      </Card>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card as="section" aria-labelledby="np-addresses" className="flex flex-col gap-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <SubTitle id="np-addresses">Адреси, що потребують уточнення</SubTitle>
              <Text variant="muted" className="text-small">
                Без точного відділення ТТН не створиться
              </Text>
            </div>
            {unresolved.total > 0 ? <Tag variant="navy">{unresolved.total}</Tag> : null}
          </div>
          {unresolved.total === 0 ? (
            <Text variant="muted">Усі адреси Нової Пошти зіставлені.</Text>
          ) : (
            <ul className="flex flex-col divide-y divide-grey-border">
              {unresolved.items.map((item) => (
                <li key={item.id} className="flex items-center gap-3 py-2.5">
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-ice text-blue">
                    <PinIcon className="size-4" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-semibold break-words text-navy">{item.clientName}</span>
                    <Text as="span" variant="muted" className="text-small break-words">
                      {`${item.kindLabel} · ${item.text}`}
                    </Text>
                  </span>
                  <ButtonLink
                    href={`/clients/${item.clientId}?tab=addresses`}
                    variant="outline"
                    size="sm"
                  >
                    Уточнити
                  </ButtonLink>
                </li>
              ))}
            </ul>
          )}
          <AutoResolve action={actions.autoResolve} />
        </Card>

        <Card as="section" aria-labelledby="np-weights" className="flex flex-col gap-3">
          <div id="np-weights-anchor" className="flex flex-col gap-0.5">
            <SubTitle id="np-weights">Вага порожніх боксів</SubTitle>
            <Text variant="muted" className="text-small">
              Додається до ваги льоду в ТТН. Порожнє поле: вага невідома, рахується лише лід.
            </Text>
          </div>
          <EmptyWeightForm action={actions.saveWeight} boxTypes={view.boxTypes} />
        </Card>
      </div>

      <section aria-labelledby="np-senders" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SectionTitle id="np-senders">Відправник по локаціях</SectionTitle>
          {/* Кнопка кабінету, як у прототипі (D351): той самий вибір зі списку акаунта. */}
          <ModalButton
            label="Завантажити з кабінету Нової Пошти"
            title="Відправник з кабінету Нової Пошти"
            buttonVariant="outline"
            buttonSize="sm"
            icon={<DownloadIcon className="size-4" />}
          >
            <CabinetSenderPicker locations={view.locations} actions={actions} />
          </ModalButton>
        </div>
        <ul className="grid gap-4 lg:grid-cols-2">
          {view.locations.map((location) => (
            <Card as="li" key={location.locationId} className="flex flex-col gap-3">
              <div className="flex items-start justify-between gap-3">
                <SubTitle>{location.name}</SubTitle>
                <Tag className="shrink-0" variant={location.isConfigured ? "green" : "amber"}>
                  {location.isConfigured ? "Налаштовано" : "Не налаштовано"}
                </Tag>
              </div>
              {location.isConfigured ? (
                <DetailList
                  items={[
                    { label: "Відправник", value: location.senderName ?? "—" },
                    { label: "Контактна особа", value: location.contactName ?? "—" },
                    { label: "Телефон", value: location.phone ?? "—" },
                    { label: "Відправляємо з", value: location.addressName ?? "—" },
                    { label: "Платник «Третя особа»", value: location.thirdPartyName ?? "—" },
                  ]}
                />
              ) : (
                <Text variant="muted">
                  Поки відправника немає, ТТН для замовлень цієї локації не створюються.
                </Text>
              )}
              <ModalButton
                label={location.isConfigured ? "Змінити відправника" : "Налаштувати відправника"}
                title={`Відправник · ${location.name}`}
                buttonVariant={location.isConfigured ? "outline" : "fill"}
                icon={
                  location.isConfigured ? (
                    <PencilIcon className="size-4" />
                  ) : (
                    <PlusIcon className="size-4" />
                  )
                }
                className="mt-auto"
              >
                <SenderForm
                  locationId={location.locationId}
                  currentPhone={location.phone}
                  actions={actions}
                />
              </ModalButton>
              {location.isConfigured ? (
                <ModalButton
                  label={location.thirdPartyName ? "Змінити третю особу" : "Задати третю особу"}
                  title={`Третя особа · ${location.name}`}
                  buttonVariant="outline"
                  icon={<PencilIcon className="size-4" />}
                >
                  <ThirdPartyForm
                    locationId={location.locationId}
                    currentName={location.thirdPartyName}
                    actions={actions}
                  />
                </ModalButton>
              ) : null}
            </Card>
          ))}
        </ul>
      </section>
    </div>
  );
}
