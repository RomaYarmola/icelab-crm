import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { withActor } from "@/db/actor";
import { orderPaymentLinks, orders, settings } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { linkKey, purposeFor, splitPaymentGroups } from "@/utils/debtMessage";
import { kopecksToUah, toKopecks } from "./cash-rules";
import { parseInput, ValidationError } from "./errors";
import { type AppUser, requirePermission } from "./guards";
import { can } from "./permissions";
import { loadMoneyReceived } from "./order-received";
import {
  type CallOptions,
  createIbanInvoice,
  getIbanOplataKey,
  type IbanAccount,
  IbanOplataError,
  listIbanAccounts,
} from "./ibanoplata/client";
import { listDebts } from "./payment-views";

/**
 * Автоматичні посилання на оплату (D239, варіант А з D202). Суму й призначення з номерами замовлень
 * рахує сервер за поточними боргами; реквізити беремо зі збережених у кабінеті IBAN oplata, який
 * саме рахунок, обирають на вкладці «Банк». Ручний спосіб (D203) лишається запасним.
 */

export const IBAN_ACCOUNT_KEY = "payment.ibanoplata_account";

const uuid = z.uuid("Некоректний ідентифікатор.");

async function savedAccountUid(db: AnyPgDatabase): Promise<string | null> {
  const [row] = await db.select().from(settings).where(eq(settings.key, IBAN_ACCOUNT_KEY));
  return typeof row?.value === "string" ? row.value : null;
}

/** Рахунок для посилань: вибраний, а якщо вибору не було, то єдиний чинний. */
function pickAccount(accounts: IbanAccount[], saved: string | null): IbanAccount | null {
  const active = accounts.filter((account) => !account.isSuspended);
  if (saved) return active.find((account) => account.ibanAccountUid === saved) ?? null;
  return active.length === 1 ? active[0]! : null;
}

export type PaymentLinkStatus = {
  hasKey: boolean;
  /** Чинні рахунки з кабінету сервісу; IBAN показуємо лише кінцівкою. */
  accounts: { uid: string; label: string }[];
  selectedUid: string | null;
  error: string | null;
};

/** Стан підключення для вкладки «Банк»: ключ, рахунки сервісу й вибраний. */
export async function getPaymentLinkStatus(
  db: AnyPgDatabase,
  actor: AppUser,
  options: CallOptions = {},
): Promise<PaymentLinkStatus> {
  requirePermission(actor, "bank_payments", "read");
  const hasKey = Boolean(options.key === undefined ? getIbanOplataKey() : options.key);
  if (!hasKey) return { hasKey, accounts: [], selectedUid: null, error: null };
  const saved = await savedAccountUid(db);
  try {
    const accounts = await listIbanAccounts(db, options);
    return {
      hasKey,
      accounts: accounts
        .filter((account) => !account.isSuspended)
        .map((account) => ({
          uid: account.ibanAccountUid,
          label: `${account.organizationName}, рахунок …${account.iban.slice(-4)}`,
        })),
      selectedUid: pickAccount(accounts, saved)?.ibanAccountUid ?? null,
      error: null,
    };
  } catch (error) {
    if (!(error instanceof IbanOplataError)) throw error;
    return { hasKey, accounts: [], selectedUid: saved, error: error.message };
  }
}

export async function setPaymentLinkAccount(
  db: AnyPgDatabase,
  actor: AppUser,
  accountUid: string,
  options: CallOptions = {},
): Promise<void> {
  requirePermission(actor, "bank_payments", "write");
  let accounts: IbanAccount[];
  try {
    accounts = await listIbanAccounts(db, options);
  } catch (error) {
    if (error instanceof IbanOplataError) throw new ValidationError(error.message);
    throw error;
  }
  if (!pickAccount(accounts, accountUid)) {
    throw new ValidationError("Оберіть чинний рахунок зі списку.");
  }
  await withActor(db, actor.id, async (tx) => {
    await tx
      .insert(settings)
      .values({ key: IBAN_ACCOUNT_KEY, value: accountUid })
      .onConflictDoUpdate({ target: settings.key, set: { value: accountUid } });
    // Збережені посилання ведуть на попередній рахунок: наступне копіювання створить нові.
    await tx.delete(orderPaymentLinks);
  });
}

const requestSchema = z.object({
  clientId: uuid,
  orderIds: z.array(uuid).min(1, "Відзначте хоча б одне замовлення.").max(200),
});

export type CreatedLinks = {
  /** Посилання за ключем групи (`linkKey`). */
  links: Record<string, string>;
  /** Чому створено не всі; `null`, якщо все вдалось. */
  error: string | null;
};

/**
 * Створює посилання на оплату відзначених замовлень боргу клієнта: по одному на кожну групу, що
 * вміщається в призначення платежу. Помилка на котромусь не губить уже створені.
 */
export async function createPaymentLinks(
  db: AnyPgDatabase,
  actor: AppUser,
  input: z.input<typeof requestSchema>,
  options: CallOptions & { now?: Date } = {},
): Promise<CreatedLinks> {
  requirePermission(actor, "bank_payments", "write");
  const data = parseInput(requestSchema, input);
  const debt = (await listDebts(db, actor, options.now)).find(
    (item) => item.clientId === data.clientId,
  );
  const wanted = new Set(data.orderIds);
  const selected = debt?.orders.filter((order) => wanted.has(order.id)) ?? [];
  if (selected.length !== wanted.size) {
    throw new ValidationError("Борги змінились: оновіть сторінку й повторіть.");
  }
  // По ТОВ платять окремо, посилань їм не даємо (D375).
  if (selected.some((order) => order.paymentKind === "company")) {
    throw new ValidationError("Для оплати на ТОВ посилання не створюємо.");
  }
  const links: Record<string, string> = {};
  try {
    const account = pickAccount(await listIbanAccounts(db, options), await savedAccountUid(db));
    if (!account) {
      return { links, error: "Оберіть рахунок для посилань на вкладці «Банк»." };
    }
    for (const group of splitPaymentGroups(selected)) {
      const invoice = await createIbanInvoice(
        db,
        {
          organizationName: account.organizationName,
          identificationCode: account.identificationCode,
          iban: account.iban,
          amount: group.kopecks / 100,
          paymentPurpose: group.purpose,
        },
        options,
      );
      links[linkKey(group)] = invoice.ibanInvoiceUrl;
    }
  } catch (error) {
    if (!(error instanceof IbanOplataError)) throw error;
    return { links, error: error.message };
  }
  return { links, error: null };
}

/** Що показати в блоці «Оплата» картки замовлення (D375). */
export type OrderPaymentLinkView = {
  number: number;
  /** Скільки ще треба сплатити, гривні. */
  remaining: string;
  /** Уже створене посилання на цю саму суму. */
  url: string | null;
};

/**
 * Замовлення, яке можна оплатити за посиланням: оплата на ФОП, не скасоване, не оплачене. Чернетка
 * теж: передплату просять одразу. `null`, якщо посилання для нього не потрібне.
 */
async function payableOrder(
  db: AnyPgDatabase,
  orderId: string,
): Promise<OrderPaymentLinkView | null> {
  const [order] = await db
    .select({
      id: orders.id,
      number: orders.number,
      status: orders.status,
      total: orders.total,
      paymentKind: orders.paymentKind,
    })
    .from(orders)
    .where(and(eq(orders.id, orderId), isNull(orders.deletedAt)));
  if (!order || order.number === null || order.paymentKind !== "fop") return null;
  if (["cancelled", "paid", "closed"].includes(order.status)) return null;
  const received = (await loadMoneyReceived(db, [order])).get(order.id);
  if (received?.full) return null;
  const kopecks = toKopecks(order.total) - toKopecks(received?.amount ?? "0");
  if (kopecks <= 0) return null;
  const remaining = kopecksToUah(kopecks);
  const [saved] = await db
    .select()
    .from(orderPaymentLinks)
    .where(eq(orderPaymentLinks.orderId, order.id));
  const isCurrent = saved !== undefined && toKopecks(saved.amount) === kopecks;
  return { number: order.number, remaining, url: isCurrent ? saved.url : null };
}

/** Блок «Оплата» для картки: `null` без права, ключа сервісу чи коли платити за посиланням нема за що. */
export async function getOrderPaymentLink(
  db: AnyPgDatabase,
  actor: AppUser,
  orderId: string,
  hasKey: boolean = Boolean(getIbanOplataKey()),
): Promise<OrderPaymentLinkView | null> {
  if (!hasKey || !can(actor, "order_payment_link", "write")) return null;
  return payableOrder(db, parseInput(uuid, orderId));
}

/** Посилання на оплату замовлення: збережене, а якщо його немає чи змінилась сума, то нове. */
export async function createOrderPaymentLink(
  db: AnyPgDatabase,
  actor: AppUser,
  orderId: string,
  options: CallOptions = {},
): Promise<string> {
  requirePermission(actor, "order_payment_link", "write");
  const id = parseInput(uuid, orderId);
  const order = await payableOrder(db, id);
  if (!order) throw new ValidationError("Для цього замовлення посилання на оплату не потрібне.");
  if (order.url) return order.url;
  let url: string;
  try {
    const account = pickAccount(await listIbanAccounts(db, options), await savedAccountUid(db));
    if (!account) {
      throw new ValidationError(
        "Рахунок для посилань не вибрано. Його обирає власник: «Оплати», вкладка «Банк».",
      );
    }
    const invoice = await createIbanInvoice(
      db,
      {
        organizationName: account.organizationName,
        identificationCode: account.identificationCode,
        iban: account.iban,
        amount: toKopecks(order.remaining) / 100,
        paymentPurpose: purposeFor([order.number]),
      },
      options,
    );
    url = invoice.ibanInvoiceUrl;
  } catch (error) {
    if (error instanceof IbanOplataError) throw new ValidationError(error.message);
    throw error;
  }
  const values = { amount: order.remaining, url, createdBy: actor.id };
  await withActor(db, actor.id, async (tx) => {
    await tx
      .insert(orderPaymentLinks)
      .values({ orderId: id, ...values })
      .onConflictDoUpdate({ target: orderPaymentLinks.orderId, set: values });
  });
  return url;
}
