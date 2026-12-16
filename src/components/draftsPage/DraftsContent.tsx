import Link from "next/link";
import { INLINE_HINTS, SCREEN_HINTS } from "@/constants/hints";
import type { IntakeDraft } from "@/server/intake/drafts";
import { formatIsoDate } from "@/utils/isoDate";
import { formatDateTime } from "@/utils/formatDate";
import DeleteRecordForm from "../clientsPage/DeleteRecordForm";
import type { FormAction } from "../clientsPage/clientActions";
import ActionForm from "../intakePage/ActionForm";
import ButtonLink from "../shared/buttons/ButtonLink";
import Tag from "../shared/chips/Tag";
import EmptyState from "../shared/emptyState/EmptyState";
import ScreenHint from "../shared/hint/ScreenHint";
import ChatIcon from "../shared/icons/ChatIcon";
import OrdersIcon from "../shared/icons/OrdersIcon";
import ListPanel, { listPanelRowClassName } from "../shared/cards/ListPanel";
import ListViewSwitcher from "../shared/table/ListViewSwitcher";
import Notification from "../shared/notification/Notification";
import Text from "../shared/texts/Text";
import OrdersTabs from "./OrdersTabs";
import { withoutMethodName } from "@/utils/delivery";
import { getCardClassName } from "@/components/shared/cards/cardStyles";

export interface DraftsActions {
  confirm: FormAction;
  reject: FormAction;
}

interface DraftsContentProps {
  drafts: IntakeDraft[];
  actions: DraftsActions;
}

const SOURCE_LABELS = { telegram: "Telegram", site: "Сайт" } as const;
const NOT_SET = "Не вказано";

/** Розпізнані поля чернетки: порожнє значення (`null`) підсвічується. */
function fieldsOf(draft: IntakeDraft): { label: string; value: string | null }[] {
  const kg = Number(draft.kgSold);
  return [
    { label: "Дата", value: formatIsoDate(draft.orderDate) },
    { label: "Кілограмів", value: kg > 0 ? `${kg.toLocaleString("uk-UA")} кг` : null },
    { label: "Тип льоду", value: draft.iceName },
    ...(draft.goodsText ? [{ label: "Інші товари", value: draft.goodsText }] : []),
    {
      label: "Доставка",
      value:
        [
          draft.deliveryLabel,
          withoutMethodName(draft.deliveryLabel, draft.deliveryText),
          draft.timeWindow,
        ]
          .filter(Boolean)
          .join(", ") || null,
    },
    { label: "Тара", value: draft.boxText },
    { label: "Коментар", value: draft.comment },
  ];
}

/**
 * Вкладка «Чернетки» (ТЗ 6.9): кожна заявка з Telegram чи сайту з вихідним текстом, розпізнаними
 * полями (порожні підсвічені) і кнопками. Чернетку без визначеного клієнта підтвердити не можна:
 * спершу «Виправити» й вибір справжнього клієнта.
 */
export default function DraftsContent({ drafts, actions }: DraftsContentProps) {
  return (
    <div className="flex flex-col gap-4">
      <OrdersTabs active="drafts" draftsCount={drafts.length} />
      <ScreenHint hint={SCREEN_HINTS.drafts} />
      {drafts.length === 0 ? (
        <EmptyState
          icon={<OrdersIcon className="size-10" />}
          title="Чернеток немає"
          description={INLINE_HINTS.draftsEmpty}
        />
      ) : (
        <ListViewSwitcher
          storageKey="drafts"
          fallback="cards"
          views={{
            cards: (
              <ul className="grid gap-4 lg:grid-cols-2">
                {drafts.map((draft) => (
                  <li
                    key={draft.orderId}
                    className={getCardClassName({ className: "flex flex-col gap-3" })}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <Link
                          href={`/orders/${draft.orderId}`}
                          className="text-h2 break-words text-navy underline-offset-2 lg:hover:underline"
                        >
                          {draft.clientName}
                          {draft.number ? ` · № ${draft.number}` : ""}
                        </Link>
                        <Text variant="muted">
                          {draft.locationName} · {formatDateTime(new Date(draft.createdAt))}
                          {draft.authorName ? ` · ${draft.authorName}` : ""}
                        </Text>
                      </div>
                      <Tag className="shrink-0">{SOURCE_LABELS[draft.source]}</Tag>
                    </div>

                    {draft.sourceText ? (
                      <blockquote className="rounded-field bg-grey-light px-4 py-3 text-body whitespace-pre-line text-navy">
                        {draft.sourceText}
                      </blockquote>
                    ) : null}

                    {draft.isPlaceholder ? (
                      <Notification variant="warning">
                        Клієнта не визначено. Створіть нового з даних заявки або натисніть
                        «Виправити» й оберіть наявного, тоді можна підтвердити.
                      </Notification>
                    ) : null}

                    <dl className="flex flex-col gap-3">
                      {fieldsOf(draft).map((field) => (
                        <div key={field.label} className="flex flex-col gap-0.5">
                          <dt>
                            <Text as="span" variant="muted">
                              {field.label}
                            </Text>
                          </dt>
                          <dd className="text-body break-words whitespace-pre-line text-navy">
                            {field.value ? (
                              field.value
                            ) : (
                              // Порожні поля підсвічені: це те, що система не змогла розпізнати (ТЗ 6.9).
                              <span className="inline-block rounded-field bg-status-in-production px-2 text-status-in-production-text">
                                {NOT_SET}
                              </span>
                            )}
                          </dd>
                        </div>
                      ))}
                    </dl>

                    {draft.unclear.length > 0 ? (
                      <Notification variant="info" title="Неясно">
                        <ul className="flex list-disc flex-col gap-1 pl-5">
                          {draft.unclear.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      </Notification>
                    ) : null}

                    <div className="flex flex-col gap-2">
                      {draft.isPlaceholder ? null : (
                        <ActionForm
                          action={actions.confirm}
                          fields={{ orderId: draft.orderId }}
                          label="Підтвердити"
                          loadingText="Підтверджуємо…"
                          variant="fill"
                        />
                      )}
                      {draft.isPlaceholder ? (
                        <ButtonLink href={`/clients/new?draft=${draft.orderId}`}>
                          Створити клієнта
                        </ButtonLink>
                      ) : null}
                      <ButtonLink href={`/orders/${draft.orderId}/edit`} variant="outline">
                        Виправити
                      </ButtonLink>
                      <DeleteRecordForm
                        action={actions.reject}
                        id={draft.orderId}
                        summary="Відхилити"
                        warning="Чернетку буде видалено. Заявка лишиться в історії приймання."
                      />
                    </div>
                  </li>
                ))}
              </ul>
            ),
            list: <DraftsCompactList drafts={drafts} actions={actions} />,
          }}
        />
      )}
    </div>
  );
}

/**
 * Заявки компактним списком (D317, вигляд «Список» на комп'ютері): хто, скільки й коли одним
 * рядком, вихідний текст скорочено, що неясно, і головні дії. Відхилити можна в картках чи в
 * самому замовленні.
 */
function DraftsCompactList({ drafts, actions }: DraftsContentProps) {
  return (
    <ListPanel label="Чернетки">
      {drafts.map((draft) => {
        const kg = Number(draft.kgSold);
        const facts = [
          kg > 0 ? `${kg.toLocaleString("uk-UA")} кг` : null,
          draft.iceName,
          `на ${formatIsoDate(draft.orderDate)}`,
          draft.deliveryLabel,
        ].filter(Boolean);
        return (
          <li key={draft.orderId} className={listPanelRowClassName}>
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-blue-soft text-blue">
              <ChatIcon className="size-4.5" />
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <p className="flex min-w-0 items-baseline gap-2">
                <Link
                  href={`/orders/${draft.orderId}`}
                  className="truncate font-semibold text-navy hover:text-blue"
                >
                  {draft.clientName}
                </Link>
                <span className="shrink-0 text-small font-semibold text-grey-muted">
                  {draft.number ? `№ ${draft.number} · ` : ""}
                  {SOURCE_LABELS[draft.source]}
                </span>
              </p>
              <p className="truncate text-caption text-grey-text">{facts.join(" · ")}</p>
              {draft.sourceText ? (
                <p className="truncate text-caption text-grey-muted italic">«{draft.sourceText}»</p>
              ) : null}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {draft.isPlaceholder ? (
                <Tag variant="red">Клієнта не визначено</Tag>
              ) : draft.unclear.length > 0 ? (
                <Tag variant="amber">Неясно: {draft.unclear[0]}</Tag>
              ) : null}
              {draft.isPlaceholder ? (
                <ButtonLink
                  href={`/clients/new?draft=${draft.orderId}`}
                  size="sm"
                  fullWidth={false}
                >
                  Створити клієнта
                </ButtonLink>
              ) : (
                <ActionForm
                  action={actions.confirm}
                  fields={{ orderId: draft.orderId }}
                  label="Підтвердити"
                  loadingText="Підтверджуємо…"
                  variant="fill"
                  size="sm"
                />
              )}
              <ButtonLink
                href={`/orders/${draft.orderId}/edit`}
                variant="outline"
                size="sm"
                fullWidth={false}
              >
                Виправити
              </ButtonLink>
            </div>
          </li>
        );
      })}
    </ListPanel>
  );
}
