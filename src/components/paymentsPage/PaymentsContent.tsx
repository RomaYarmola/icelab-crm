import type { MonobankStatus } from "@/server/monobank/status";
import { formatDateTime } from "@/utils/formatDate";
import { splitCompanyDebts } from "@/utils/debtFilters";
import type { PaymentTab, PaymentParams } from "@/utils/paymentParams";
import type { MonthSummary } from "@/server/month-summary";
import type { ClientDebt, QueueItem, StatementPage } from "@/server/payment-views";
import type { PaymentLinkStatus } from "@/server/payment-links";
import ActionForm from "../intakePage/ActionForm";
import type { FormAction } from "../clientsPage/clientActions";
import TabLinks from "../shared/tabs/TabLinks";
import DebtsTab from "./DebtsTab";
import PaymentLinkSettings from "./PaymentLinkSettings";
import ImportTab from "./ImportTab";
import { PAYMENTS_CONTROLS_ID } from "./paymentsControls";
import QueueTab from "./QueueTab";
import RequisitesForm from "./RequisitesForm";
import SummaryTab from "./SummaryTab";
import StatementTab from "./StatementTab";
import type { PaymentActions } from "./paymentTypes";
import Card from "../shared/cards/Card";
import Notification from "../shared/notification/Notification";
import Text from "../shared/texts/Text";
import SectionTitle from "../shared/titles/SectionTitle";

interface PaymentsContentProps {
  params: PaymentParams;
  queueCount: number;
  queuePage: number;
  queue: QueueItem[] | null;
  statement: StatementPage | null;
  debts: ClientDebt[] | null;
  summary: MonthSummary | null;
  month: string;
  debtDays: number;
  requisites: string | null;
  monobank: MonobankStatus;
  /** Є ключ IBAN oplata: на «Боргах» посилання створюються кнопкою. */
  hasLinkKey: boolean;
  /** Стан IBAN oplata для вкладки «Банк». */
  linkStatus: PaymentLinkStatus | null;
  canSync: boolean;
  canUnmatch: boolean;
  actions: PaymentActions;
}

/**
 * Екран «Оплати» (B13, ТЗ 6.10): вкладки «Нерозпізнані» (черга з підказками), «Виписка» (фільтри) і
 * «Банк» (підключення monobank: токен «є/немає», рахунок ФОП, остання синхронізація). Борги й
 * зведення за місяць додають наступні кроки.
 */
export default function PaymentsContent({
  params,
  queueCount,
  queuePage,
  queue,
  statement,
  debts,
  summary,
  month,
  debtDays,
  requisites,
  monobank,
  hasLinkKey,
  linkStatus,
  canSync,
  canUnmatch,
  actions,
}: PaymentsContentProps) {
  const syncAction: FormAction = actions.sync;
  const tabs: { id: PaymentTab; label: string; count?: number }[] = [
    { id: "queue", label: "Нерозпізнані", count: queueCount },
    { id: "statement", label: "Виписка" },
    { id: "debts", label: "Борги" },
    { id: "debts-company", label: "Борги ТОВ" },
    { id: "summary", label: "Зведення" },
    ...(canSync ? [{ id: "import" as const, label: "Імпорт" }] : []),
    { id: "bank", label: "Банк" },
  ];
  return (
    <div className="flex flex-col gap-6">
      {/* Вкладки й перемикач вигляду списку в одному рядку, як у прототипі (D326). */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabLinks
          label="Розділи оплат"
          activeId={params.tab}
          items={tabs.map((tab) => ({ ...tab, href: `/payments?tab=${tab.id}` }))}
        />
        <div id={PAYMENTS_CONTROLS_ID} className="flex shrink-0 items-center empty:hidden" />
      </div>
      {params.tab === "queue" && queue ? (
        <QueueTab items={queue} total={queueCount} page={queuePage} actions={actions} />
      ) : null}
      {params.tab === "statement" && statement ? (
        <StatementTab
          statement={statement}
          params={params}
          canUnmatch={canUnmatch}
          actions={actions}
        />
      ) : null}
      {params.tab === "debts" && debts ? (
        <DebtsTab
          debts={splitCompanyDebts(debts).other}
          requisites={requisites}
          debtDays={debtDays}
          createLinks={hasLinkKey && canSync ? actions.createLinks : null}
        />
      ) : null}
      {params.tab === "debts-company" && debts ? (
        <DebtsTab
          debts={splitCompanyDebts(debts).company}
          requisites={null}
          debtDays={debtDays}
          createLinks={null}
          isCompany
        />
      ) : null}
      {params.tab === "summary" && summary ? <SummaryTab summary={summary} month={month} /> : null}
      {params.tab === "import" && canSync ? <ImportTab actions={actions} /> : null}
      {params.tab === "bank" ? (
        <section aria-labelledby="payments-bank" className="flex max-w-xl flex-col gap-3">
          <SectionTitle id="payments-bank">Банк (monobank)</SectionTitle>
          {monobank.hasToken ? (
            <Notification variant="success">Токен monobank налаштовано.</Notification>
          ) : (
            <Notification variant="warning" title="Токен не налаштований">
              Додайте у змінні середовища сервера токен monobank (MONOPAY_API_KEY) і перезапустіть
              застосунок. На екрані він не показується.
            </Notification>
          )}
          <Text variant="muted">
            Забираємо лише надходження на рахунок ФОП. Особисті картки з того ж токена не зберігаємо
            й не читаємо.
          </Text>
          {monobank.accounts.length === 0 ? (
            <Text variant="muted">Рахунок ще не підключено: натисніть кнопку нижче.</Text>
          ) : (
            <ul className="flex flex-col gap-3">
              {monobank.accounts.map((account) => (
                <Card as="li" key={account.id} className="flex flex-col gap-1">
                  <Text variant="label">{account.label}</Text>
                  <Text variant="muted">
                    {account.lastSyncedAt
                      ? `Остання перевірка: ${formatDateTime(account.lastSyncedAt)}`
                      : "Ще не перевіряли."}
                  </Text>
                  {account.lastError ? (
                    <Text variant="muted">Помилка: {account.lastError}</Text>
                  ) : null}
                </Card>
              ))}
            </ul>
          )}
          {canSync ? <RequisitesForm requisites={requisites} action={actions.requisites} /> : null}
          {canSync ? (
            <ActionForm
              action={syncAction}
              label="Перевірити з’єднання й забрати виписку"
              loadingText="Забираємо…"
              disabled={!monobank.hasToken}
            />
          ) : null}
        </section>
      ) : null}
      {params.tab === "bank" && linkStatus ? (
        <div className="max-w-xl">
          <PaymentLinkSettings
            status={linkStatus}
            canWrite={canSync}
            action={actions.linkAccount}
          />
        </div>
      ) : null}
    </div>
  );
}
