import type { Metadata } from "next";
import PaymentsContent from "@/components/paymentsPage/PaymentsContent";
import { getDb } from "@/db/client";
import { getLocationFilter } from "@/server/location-filter";
import { getMonthSummary } from "@/server/month-summary";
import { getMonobankStatus } from "@/server/monobank/status";
import { getIbanOplataKey } from "@/server/ibanoplata/client";
import { getPaymentLinkStatus } from "@/server/payment-links";
import {
  countQueue,
  getRequisites,
  listDebts,
  listQueue,
  listStatement,
  loadDebtDays,
  PAGE_SIZE,
} from "@/server/payment-views";
import { can } from "@/server/permissions";
import { requirePageUser } from "@/server/page-access";
import { todayIso } from "@/utils/isoDate";
import { parsePaymentParams } from "@/utils/paymentParams";
import {
  commitImportAction,
  createPaymentLinksAction,
  ignorePaymentAction,
  matchByNumbersAction,
  matchPaymentAction,
  matchSelectedAction,
  previewImportAction,
  restorePaymentAction,
  saveLinkAccountAction,
  saveRequisitesAction,
  syncMonobankAction,
  unmatchPaymentAction,
} from "./actions";

export const metadata: Metadata = { title: "Оплати" };

/**
 * Екран «Оплати» (B13, ТЗ 6.10): черга «Нерозпізнані», «Виписка» і підключення банку. Власник і
 * бухгалтер; скасувати зіставлення може лише власник. Стан (вкладка, фільтри, сторінка) в адресі.
 */
export default async function PaymentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePageUser("payments");
  const params = parsePaymentParams(await searchParams);
  const db = getDb();
  const isDebts = params.tab === "debts" || params.tab === "debts-company";
  const needsRequisites = params.tab === "debts" || params.tab === "bank";
  // Зведення й борги рахуються за містом з шапки.
  const location = params.tab === "summary" || isDebts ? await getLocationFilter() : null;
  const month = params.month ?? todayIso().slice(0, 7);
  // Скільки в черзі, знаємо до її сторінки: після зіставлення останнього платежу на останній
  // сторінці показуємо попередню, а не порожню (D341).
  const queueCount = await countQueue(db, user);
  const queuePage = Math.min(params.page, Math.max(1, Math.ceil(queueCount / PAGE_SIZE)));
  const [queue, statement, debts, summary, debtDays, requisites, monobank, links] =
    await Promise.all([
      params.tab === "queue" ? listQueue(db, user, queuePage) : null,
      params.tab === "statement" ? listStatement(db, user, params) : null,
      isDebts ? listDebts(db, user, undefined, location?.selectedId ?? null) : null,
      params.tab === "summary"
        ? getMonthSummary(db, user, { month, locationId: location?.selectedId })
        : null,
      loadDebtDays(db),
      needsRequisites ? getRequisites(db, user) : null,
      params.tab === "bank" ? getMonobankStatus(db, user) : { hasToken: false, accounts: [] },
      params.tab === "bank" ? getPaymentLinkStatus(db, user) : null,
    ]);
  return (
    <PaymentsContent
      params={params}
      queueCount={queueCount}
      queuePage={queuePage}
      queue={queue}
      statement={statement}
      debts={debts}
      summary={summary}
      month={month}
      debtDays={debtDays}
      requisites={requisites}
      monobank={monobank}
      hasLinkKey={Boolean(getIbanOplataKey())}
      linkStatus={links}
      canSync={can(user, "bank_payments", "write")}
      canUnmatch={can(user.role, "cash_reversal", "write")}
      actions={{
        sync: syncMonobankAction,
        match: matchPaymentAction,
        ignore: ignorePaymentAction,
        restore: restorePaymentAction,
        unmatch: unmatchPaymentAction,
        byNumbers: matchByNumbersAction,
        selected: matchSelectedAction,
        requisites: saveRequisitesAction,
        linkAccount: saveLinkAccountAction,
        createLinks: createPaymentLinksAction,
        importPreview: previewImportAction,
        importCommit: commitImportAction,
      }}
    />
  );
}
