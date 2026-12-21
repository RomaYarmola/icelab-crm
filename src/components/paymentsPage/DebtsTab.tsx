"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { cn } from "@/utils/cn";
import { getInitial } from "@/utils/initials";
import {
  DELIVERY_METHOD_LABELS,
  PAYMENT_KIND_INLINE_LABELS,
  PAYMENT_KIND_LABELS,
} from "@/constants/orders";
import type { ClientDebt } from "@/server/payment-views";
import {
  countDebtFilters,
  DEBT_PARAMS,
  filterDebts,
  hasDebtSearch,
  readDebtFilters,
} from "@/utils/debtFilters";
import {
  amountField,
  buildDebtMessage,
  linkKey,
  PURPOSE_MAX,
  splitPaymentGroups,
} from "@/utils/debtMessage";
import { formatMoney } from "@/utils/formatNumber";
import { formatIsoDate } from "@/utils/isoDate";
import { parseDecimal } from "@/utils/orderMath";
import { pluralUk } from "@/utils/plural";
import MainButton from "../shared/buttons/MainButton";
import Avatar from "../shared/avatar/Avatar";
import Card from "../shared/cards/Card";
import StatSummary from "../shared/cards/StatSummary";
import SegmentedControl from "../shared/chips/SegmentedControl";
import ModalButton from "../shared/modal/ModalButton";
import CheckboxMark from "../shared/customizedInput/CheckboxMark";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import Disclosure from "../shared/disclosure/Disclosure";
import EmptyState from "../shared/emptyState/EmptyState";
import Tag from "../shared/chips/Tag";
import Text from "../shared/texts/Text";
import Notification from "../shared/notification/Notification";
import FiltersButton from "../shared/search/FiltersButton";
import FilterSelect from "../shared/search/FilterSelect";
import ListToolbar from "../shared/search/ListToolbar";
import SearchField from "../shared/search/SearchField";
import SlotPortal from "../shared/slot/SlotPortal";
import ViewSwitch, { useListView } from "../shared/table/ViewSwitch";
import DebtsTable from "./DebtsTable";
import type { PaymentActions } from "./paymentTypes";

interface DebtsTabProps {
  debts: ClientDebt[];
  requisites: string | null;
  debtDays: number;
  /** Створення посилань сервісом; `null`: ключа немає чи роль не має права, лишається вручну. */
  createLinks: PaymentActions["createLinks"] | null;
  /** Вкладка «Борги ТОВ» (D375): без посилань на оплату й реквізитів ФОП. */
  isCompany?: boolean;
}

/**
 * Вкладка «Борги» (ТЗ 6.10, D196, D197, D321, D361): клієнти з відправленими, але не оплаченими
 * замовленнями (поріг у днях від відправки чи видачі). Угорі підсумок і порядок «за сумою / за
 * терміном», далі картки боржників. У вікні «Деталі» можна відзначити замовлення й отримати готове
 * повідомлення з сумою й номерами для призначення платежу: його копіюють у месенджер.
 */
export default function DebtsTab({
  debts,
  requisites,
  debtDays,
  createLinks,
  isCompany = false,
}: DebtsTabProps) {
  const [sort, setSort] = useState<DebtSort>("sum");
  // Як у «Замовленнях»: на комп'ютері картки чи таблиця, вибір пам'ятає пристрій; на телефоні картки.
  const [view, setView] = useListView("debts", "cards");
  const filters = readDebtFilters(useSearchParams());
  if (debts.length === 0) {
    return (
      <EmptyState
        title={isCompany ? "Боргів ТОВ немає" : "Боргів немає"}
        description={`Тут клієнти, у яких відправлене замовлення не оплачене ${debtDays} дн. і більше${isCompany ? ", з оплатою на ТОВ." : ". Оплата на ТОВ у вкладці «Борги ТОВ»."}`}
      />
    );
  }
  const shown = filterDebts(debts, filters);
  const total = shown.reduce((sum, debt) => sum + parseDecimal(debt.total), 0);
  const orderCount = shown.reduce((sum, debt) => sum + debt.orders.length, 0);
  // Сервер віддає від найбільшого боргу; «за терміном» від найстаршого неоплаченого замовлення.
  const sorted = sort === "sum" ? shown : [...shown].sort((a, b) => oldestDays(b) - oldestDays(a));
  return (
    <div className="flex flex-col gap-4">
      <StatSummary
        items={[
          { label: "Боржників", value: shown.length },
          { label: "Замовлень", value: orderCount },
          { label: "Разом борг", value: formatMoney(total) },
        ]}
      >
        <SegmentedControl
          label="Порядок боржників"
          options={SORT_OPTIONS}
          value={sort}
          onChange={setSort}
          fullWidth
        />
      </StatSummary>
      <Notification variant="info" title="Що вважається боргом">
        Відправлене чи видане замовлення, не оплачене {debtDays} дн. і більше
        {isCompany ? ", з оплатою на ТОВ." : ". Оплата на ТОВ у вкладці «Борги ТОВ»."}
      </Notification>
      <ListToolbar
        controlsId={DEBTS_CONTROLS_ID}
        search={<SearchField label="Пошук боргів" placeholder="Клієнт, код або номер замовлення" />}
        filters={<DebtFiltersButton debts={debts} activeCount={countDebtFilters(filters)} />}
      />
      <SlotPortal id={DEBTS_CONTROLS_ID}>
        <ViewSwitch views={["cards", "table"]} value={view} onChange={setView} />
      </SlotPortal>
      {sorted.length === 0 ? (
        <EmptyState
          title="Нічого не знайдено"
          description={
            hasDebtSearch(filters)
              ? "Спробуйте іншого клієнта чи номер або приберіть фільтри."
              : undefined
          }
        />
      ) : (
        <>
          {view === "table" ? (
            <div className="hidden md:block">
              <DebtsTable
                debts={sorted}
                details={(debt) => (
                  <DebtDetailsButton
                    debt={debt}
                    requisites={requisites}
                    createLinks={createLinks}
                    isCompany={isCompany}
                  />
                )}
              />
            </div>
          ) : null}
          <ul
            className={cn(
              "grid gap-3 md:grid-cols-2 2xl:grid-cols-3",
              view === "table" && "md:hidden",
            )}
          >
            {sorted.map((debt) => (
              <DebtCard
                key={debt.clientId}
                debt={debt}
                requisites={requisites}
                createLinks={createLinks}
                isCompany={isCompany}
              />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** Місце для перемикача вигляду в кінці рядка пошуку. */
const DEBTS_CONTROLS_ID = "debts-list-controls";

/**
 * «Фільтри» боргів у вікні, як у «Замовленнях»: клієнт, спосіб оплати й доставка. У списках лише
 * те, що є серед боргів: порожніх варіантів немає.
 */
function DebtFiltersButton({ debts, activeCount }: { debts: ClientDebt[]; activeCount: number }) {
  const clients = [...debts]
    .sort((a, b) => a.clientName.localeCompare(b.clientName, "uk"))
    .map((debt) => ({ value: debt.clientId, label: `${debt.clientName} · ${debt.clientCode}` }));
  const orders = debts.flatMap((debt) => debt.orders);
  const paymentKinds = (Object.keys(PAYMENT_KIND_LABELS) as (keyof typeof PAYMENT_KIND_LABELS)[])
    .filter((kind) => orders.some((order) => order.paymentKind === kind))
    .map((kind) => ({ value: kind, label: PAYMENT_KIND_LABELS[kind] }));
  const deliveryMethods = (
    Object.keys(DELIVERY_METHOD_LABELS) as (keyof typeof DELIVERY_METHOD_LABELS)[]
  )
    .filter((method) => orders.some((order) => order.deliveryMethod === method))
    .map((method) => ({ value: method, label: DELIVERY_METHOD_LABELS[method] }));
  return (
    <FiltersButton activeCount={activeCount}>
      <FilterSelect
        paramName={DEBT_PARAMS.client}
        label="Клієнт"
        allLabel="Усі клієнти"
        options={clients}
      />
      {paymentKinds.length > 1 ? (
        <FilterSelect
          paramName={DEBT_PARAMS.payment}
          label="Спосіб оплати"
          allLabel="Усі способи"
          options={paymentKinds}
        />
      ) : null}
      <FilterSelect
        paramName={DEBT_PARAMS.delivery}
        label="Спосіб доставки"
        allLabel="Усі способи"
        options={deliveryMethods}
      />
    </FiltersButton>
  );
}

type DebtSort = "sum" | "age";

const SORT_OPTIONS = [
  { value: "sum", label: "За сумою" },
  { value: "age", label: "За терміном" },
] as const;

const oldestDays = (debt: ClientDebt) => Math.max(...debt.orders.map((order) => order.days));

/** Скільки номерів замовлень видно на картці; решта числом «+3». */
const VISIBLE_NUMBERS = 6;

/**
 * Картка боржника як `.debt-c` у прототипі (D321): хто, скільки днів, номери замовлень і сума.
 * «Деталі» відкривають вікно з вибором замовлень і повідомленням для клієнта.
 */
function DebtCard({
  debt,
  requisites,
  createLinks,
  isCompany = false,
}: {
  debt: ClientDebt;
  requisites: string | null;
  createLinks: DebtsTabProps["createLinks"];
  isCompany?: boolean;
}) {
  const days = oldestDays(debt);
  const hidden = debt.orders.length - VISIBLE_NUMBERS;
  return (
    <Card as="li" className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <Avatar>{getInitial(debt.clientName)}</Avatar>
        <div className="flex min-w-0 flex-1 flex-col">
          <p className="font-semibold break-words text-navy">{debt.clientName}</p>
          <Text as="span" variant="muted">
            {debt.clientCode}
          </Text>
        </div>
        <Tag variant={days > 14 ? "red" : days > 7 ? "amber" : "neutral"} className="shrink-0">
          {days} {pluralUk(days, ["день", "дні", "днів"])}
        </Tag>
      </div>
      <div className="flex flex-col gap-1.5">
        <Text as="span" variant="muted">
          {debt.orders.length}{" "}
          {pluralUk(debt.orders.length, ["замовлення", "замовлення", "замовлень"])}
        </Text>
        <div className="flex flex-wrap gap-1.5">
          {debt.orders.slice(0, VISIBLE_NUMBERS).map((order) => (
            <Tag key={order.id} variant="neutral">
              № {order.number ?? "—"}
            </Tag>
          ))}
          {hidden > 0 ? <Tag variant="neutral">+{hidden}</Tag> : null}
        </div>
      </div>
      <div className="mt-auto flex items-end justify-between gap-3 border-t border-grey-border pt-3">
        <div className="flex flex-col">
          <Text as="span" variant="muted">
            Борг
          </Text>
          <span className="text-h2 text-navy tabular-nums">
            {formatMoney(parseDecimal(debt.total))}
          </span>
        </div>
        <DebtDetailsButton
          debt={debt}
          requisites={requisites}
          createLinks={createLinks}
          isCompany={isCompany}
        />
      </div>
    </Card>
  );
}

/** Кнопка «Деталі» з вікном боргу: у картці й у рядку клієнта в таблиці. */
function DebtDetailsButton({
  debt,
  requisites,
  createLinks,
  isCompany = false,
}: {
  debt: ClientDebt;
  requisites: string | null;
  createLinks: DebtsTabProps["createLinks"];
  isCompany?: boolean;
}) {
  return (
    <ModalButton label="Деталі" title={`Борг: ${debt.clientName}`} buttonSize="sm">
      <DebtDetails
        debt={debt}
        requisites={requisites}
        createLinks={createLinks}
        isCompany={isCompany}
      />
    </ModalButton>
  );
}

/** Вікно боргу: які замовлення взяти, посилання на оплату й готове повідомлення клієнтові. */
export function DebtDetails({
  debt,
  requisites,
  createLinks,
  isCompany = false,
}: {
  debt: ClientDebt;
  requisites: string | null;
  createLinks: DebtsTabProps["createLinks"];
  isCompany?: boolean;
}) {
  const [checked, setChecked] = useState<Set<string>>(
    () => new Set(debt.orders.map((order) => order.id)),
  );
  const [copied, setCopied] = useState<string | null>(null);
  // Посилання за сумою й призначенням: після зміни вибору старе не потрапить у повідомлення.
  const [links, setLinks] = useState<Record<string, string>>({});
  const [isCreating, setCreating] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const selected = debt.orders.filter((order) => checked.has(order.id));
  const groups = splitPaymentGroups(selected);
  const groupLinks = groups.map((group) => links[linkKey(group)]);
  const message = buildDebtMessage(selected, requisites, groupLinks);
  const isMissingLink = groupLinks.some((link) => !link);

  const create = async () => {
    if (!createLinks) return;
    setCreating(true);
    setLinkError(null);
    setCopied(null);
    try {
      const result = await createLinks({
        clientId: debt.clientId,
        orderIds: selected.map((order) => order.id),
      });
      setLinks((previous) => ({ ...previous, ...result.links }));
      setLinkError(result.error);
    } catch {
      setLinkError("Немає зв'язку. Перевірте інтернет і повторіть.");
    } finally {
      setCreating(false);
    }
  };

  const toggle = (id: string) => {
    setCopied(null);
    setChecked((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
    } catch {
      setCopied(null);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <Text className="font-semibold">
        {debt.clientCode} · борг {formatMoney(parseDecimal(debt.total))}
      </Text>
      <fieldset className="flex flex-col gap-1">
        <legend className="sr-only">Замовлення для повідомлення</legend>
        {debt.orders.map((order) => (
          <label key={order.id} className="flex min-h-11 items-center gap-3 text-body">
            <CheckboxMark checked={checked.has(order.id)} onChange={() => toggle(order.id)} />
            <span className="min-w-0 break-words">
              № {order.number ?? "—"} · {formatIsoDate(order.orderDate)} ·{" "}
              {formatMoney(parseDecimal(order.remaining))} ·{" "}
              {DELIVERY_METHOD_LABELS[order.deliveryMethod]}, {order.days} дн. · оплата:{" "}
              {PAYMENT_KIND_INLINE_LABELS[order.paymentKind]}
            </span>
          </label>
        ))}
      </fieldset>
      {createLinks && groups.length > 0 ? (
        <div className="flex flex-col gap-2">
          {isMissingLink ? (
            <MainButton
              type="button"
              onClick={create}
              isLoading={isCreating}
              loadingText="Створюємо…"
            >
              {groups.length > 1 ? "Створити посилання на оплату" : "Створити посилання"}
            </MainButton>
          ) : (
            <Notification variant="success">Посилання додано в повідомлення.</Notification>
          )}
          {linkError ? <Notification variant="error">{linkError}</Notification> : null}
        </div>
      ) : null}
      {groups.length > 0 && !isCompany ? (
        <Disclosure
          variant="plain"
          summary={createLinks ? "Посилання вручну" : "Посилання на оплату (ibanoplata.com)"}
        >
          <div className="flex flex-col gap-4">
            <Text variant="muted">
              Створіть у кабінеті сервісу посилання з цією сумою й призначенням, вставте його нижче:
              воно потрапить у повідомлення.
              {groups.length > 1
                ? ` Призначення в сервісі не довше ${PURPOSE_MAX} символів, тому потрібно ${groups.length} посилання.`
                : ""}
            </Text>
            {groups.map((group, index) => (
              <div key={group.numbers.join("-")} className="flex flex-col gap-2">
                {groups.length > 1 ? <Text variant="label">Посилання {index + 1}</Text> : null}
                <Text>
                  Сума: <b>{amountField(group.kopecks)}</b>
                </Text>
                <MainButton
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => copy(`sum${index}`, amountField(group.kopecks))}
                >
                  {copied === `sum${index}` ? "Скопійовано" : "Скопіювати суму"}
                </MainButton>
                <Text className="break-words">
                  Призначення ({group.purpose.length} з {PURPOSE_MAX}): <b>{group.purpose}</b>
                </Text>
                <MainButton
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => copy(`purpose${index}`, group.purpose)}
                >
                  {copied === `purpose${index}` ? "Скопійовано" : "Скопіювати призначення"}
                </MainButton>
                <CustomizedInput
                  name={`link${index}`}
                  label="Посилання з сервісу"
                  autoComplete="off"
                  inputMode="url"
                  value={links[linkKey(group)] ?? ""}
                  onChange={(event) =>
                    setLinks((previous) => ({
                      ...previous,
                      [linkKey(group)]: event.target.value,
                    }))
                  }
                  hint="https://ibanoplata.com/iban-qr/…"
                />
              </div>
            ))}
          </div>
        </Disclosure>
      ) : null}
      {message ? (
        <>
          <CustomizedInput
            as="textarea"
            name="message"
            label="Повідомлення клієнтові"
            isLabelHidden
            readOnly
            value={message}
            rows={Math.min(14, message.split("\n").length + 1)}
          />
          <MainButton type="button" variant="outline" onClick={() => copy("message", message)}>
            {copied === "message" ? "Скопійовано" : "Скопіювати повідомлення"}
          </MainButton>
        </>
      ) : (
        <Text variant="muted">Відзначте хоча б одне замовлення.</Text>
      )}
    </div>
  );
}
