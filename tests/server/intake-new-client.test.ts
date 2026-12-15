import { and, eq } from "drizzle-orm";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createClientAction } from "@/app/(app)/clients/actions";
import NewClientPage from "@/app/(app)/clients/new/page";
import EditOrderPage from "@/app/(app)/orders/[id]/edit/page";
import { getDb } from "@/db/client";
import {
  clientAddresses,
  clientContacts,
  clients,
  intakeMessages,
  locations,
  orders,
  orderSources,
  profiles,
} from "@/db/schema";
import { requireUser } from "@/server/auth";
import { ForbiddenError } from "@/server/guards";
import { confirmIntakeDraft, rejectIntakeDraft } from "@/server/intake/drafts";
import { createClientForDraft, loadDraftForNewClient } from "@/server/intake/new-client";
import type { ParseResult } from "@/server/intake/schema";
import { receiveSiteLead } from "@/server/intake/site-lead";
import { processAndReply } from "@/server/intake/telegram-flow";
import { USER_ROLES, type UserRole } from "@/server/permissions";
import { INITIAL_FORM_STATE } from "@/utils/formState";
import { type OrderTestContext, setupOrderTests } from "./order-helpers";

vi.mock("@/server/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/db/client", () => ({ getDb: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

/** Куди веде `redirect`: Next.js кидає службову помилку з адресою. */
async function redirectOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    const digest = (error as { digest?: string }).digest ?? "";
    if (digest.startsWith("NEXT_REDIRECT")) return digest.split(";")[2] ?? "";
    throw error;
  }
  throw new Error("Перехід не відбувся");
}

describe("новий клієнт із чернетки заявки (D294)", () => {
  let t: OrderTestContext;
  let kyivId: string;
  let msgNo = 7000;
  const manager = () => t.users.manager;

  const parsed = (
    overrides: Partial<ParseResult> = {},
    delivery: Partial<ParseResult["delivery"]> = {},
  ): ParseResult => ({
    client: { code: null, name_guess: "Пекарня Вигадана", confidence: 0.2 },
    order_date: "2034-09-02",
    kg_sold: 40,
    ice_type: "16mm",
    box: { type_code: null, count: null, ownership: null },
    delivery: {
      method: "np",
      np_kind: "warehouse",
      city: "Вигадане",
      np_warehouse_number: "5",
      address: null,
      time_window: null,
      recipient_name: "Петро Тестовий",
      recipient_phone: "067 000 00 01",
      ...delivery,
    },
    payment_hint: null,
    comment: null,
    unclear: ["перевірте дату"],
    ...overrides,
  });

  const telegramDraft = async (result = parsed(), text = "Пекарня Вигадана 40 кг") => {
    const row = (
      await t.db
        .insert(intakeMessages)
        .values({
          telegramChatId: -1,
          telegramMessageId: (msgNo += 1),
          telegramUserId: 5001,
          locationId: kyivId,
          text,
        })
        .returning()
    )[0]!;
    const outcome = await processAndReply(t.db, row.id, {
      send: async () => undefined,
      claude: async () => ({
        result,
        usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
        model: "m",
      }),
    });
    if (outcome.status !== "drafted") throw new Error(outcome.status);
    return outcome.orderId;
  };

  const orderOf = async (id: string) =>
    (await t.db.select().from(orders).where(eq(orders.id, id)))[0]!;
  const unclearOf = async (id: string) =>
    ((await orderOf(id)).draftPayload as { unclear: string[] }).unclear;
  const clientCount = async () => (await t.db.select().from(clients)).length;
  const ready = async (id: string) => {
    const found = await loadDraftForNewClient(t.db, manager(), id);
    if (found.state !== "ready") throw new Error(found.state);
    return found.data;
  };

  beforeAll(async () => {
    t = await setupOrderTests();
    kyivId = (await t.db.select().from(locations).where(eq(locations.code, "kyiv")))[0]!.id;
    await t.db.update(profiles).set({ telegramUserId: 5001 }).where(eq(profiles.id, manager().id));
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });
  beforeEach(() => {
    vi.mocked(getDb).mockReturnValue(t.db as unknown as ReturnType<typeof getDb>);
    vi.mocked(requireUser).mockResolvedValue(manager());
  });

  it("форма отримує з чернетки назву, контакт, телефон, доставку й текст заявки; джерело лише для сайту", async () => {
    const id = await telegramDraft();
    expect(await ready(id)).toMatchObject({
      name: "Пекарня Вигадана",
      contactName: "Петро Тестовий",
      phone: "+38 067 000 00 01",
      sourceId: "",
      sourceText: "Пекарня Вигадана 40 кг",
      deliveryText: "Нова Пошта, Вигадане, відділення № 5",
      address: {
        kind: "np_warehouse",
        cityText: "Вигадане",
        npWarehouseNumber: "5",
        addressText: null,
      },
    });

    const site = await receiveSiteLead(t.db, {
      lead: {
        name: "Ольга Тестова",
        phone: "+380670000002",
        delivery: "Доставка, вул. Вигадана, 1",
        items: [{ title: "16 мм", quantity: 10, unit: "кг" }],
      },
      receivedAt: "2034-08-10T09:00:00Z",
    });
    if (!site.ok) throw new Error("сайт");
    const siteSource = (
      await t.db.select().from(orderSources).where(eq(orderSources.code, "site"))
    )[0]!.id;
    const data = await ready(site.draftId);
    expect(data).toMatchObject({
      name: "Ольга Тестова",
      contactName: "Ольга Тестова",
      phone: "+38 067 000 00 02",
      sourceId: siteSource,
      address: { kind: "delivery", addressText: "вул. Вигадана, 1" },
    });
    expect(data.sourceText).toContain("Телефон: +380670000002");
  });

  it("порожнє в заявці лишається порожнім", async () => {
    const id = await telegramDraft(
      parsed(
        { client: { code: null, name_guess: null, confidence: 0 } },
        { method: "pickup", city: null, np_warehouse_number: null, recipient_name: null },
      ),
    );
    expect(await ready(id)).toMatchObject({ name: "", contactName: "", address: null });
  });

  it("клієнт створюється й стає клієнтом чернетки: оплата з типу, адреса в картці й у чернетці, бокси без виду не губляться", async () => {
    const id = await telegramDraft(
      parsed({ box: { type_code: null, count: 2, ownership: "ours" } }),
    );
    expect((await orderOf(id)).boxCount).toBe(2);
    const before = await unclearOf(id);
    expect(before.some((line) => line.startsWith("Клієнта не визначено"))).toBe(true);

    const created = await createClientForDraft(
      t.db,
      manager(),
      id,
      {
        name: "Пекарня Вигадана",
        regionPrefix: "АА",
        legalType: "fop",
        phone: "+38 067 000 00 01",
        contactName: "Петро Тестовий",
      },
      { saveAddress: true },
    );
    expect(created.code).toMatch(/^АА\d+$/);

    const order = await orderOf(id);
    expect(order).toMatchObject({ clientId: created.id, paymentKind: "fop", boxCount: 2 });
    const [address] = await t.db
      .select()
      .from(clientAddresses)
      .where(eq(clientAddresses.clientId, created.id));
    expect(address).toMatchObject({
      kind: "np_warehouse",
      label: "Нова Пошта",
      cityText: "Вигадане",
      npWarehouseNumber: "5",
      recipientName: "Петро Тестовий",
      recipientPhone: "+380670000001",
      isDefault: true,
      isResolved: false,
    });
    expect(order.addressId).toBe(address!.id);
    const after = await unclearOf(id);
    expect(after).toEqual(before.filter((line) => !line.startsWith("Клієнта не визначено")));
    expect(after).toContain("перевірте дату");
    const [contact] = await t.db
      .select()
      .from(clientContacts)
      .where(eq(clientContacts.clientId, created.id));
    expect(contact).toMatchObject({ phone: "+380670000001", isPrimary: true });

    await confirmIntakeDraft(t.db, manager(), id);
    expect((await orderOf(id)).status).toBe("confirmed");
  });

  it("без позначки адресу не зберігаємо; вибраний у заявці спосіб оплати тип клієнта не міняє", async () => {
    const id = await telegramDraft(parsed({ payment_hint: "cash" }));
    const created = await createClientForDraft(t.db, manager(), id, {
      name: "Крамниця Уявна",
      legalType: "company",
    });
    const order = await orderOf(id);
    expect(order).toMatchObject({ paymentKind: "cash", addressId: null });
    expect(
      await t.db.select().from(clientAddresses).where(eq(clientAddresses.clientId, created.id)),
    ).toHaveLength(0);
  });

  it("новий клієнт зі звичайним способом оплати: чернетка бере його першим, перед типом (D302)", async () => {
    const id = await telegramDraft(parsed({ payment_hint: null }));
    expect((await orderOf(id)).paymentKind).toBe("unknown");
    await createClientForDraft(t.db, manager(), id, {
      name: "Кіоск Уявний",
      legalType: "company",
      usualPaymentKind: "cash",
    });
    expect((await orderOf(id)).paymentKind).toBe("cash");
  });

  it("кілька днів в одному повідомленні: клієнта отримують усі чернетки", async () => {
    const id = await telegramDraft(
      parsed({ additional_days: [{ order_date: "2034-09-05", kg_sold: 6 }] }),
    );
    const first = await orderOf(id);
    const [other] = await t.db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.telegramMessageId, first.telegramMessageId!),
          eq(orders.orderDate, "2034-09-05"),
        ),
      );
    expect((await ready(other!.id)).sourceText).toBe("Пекарня Вигадана 40 кг");

    const created = await createClientForDraft(
      t.db,
      manager(),
      other!.id,
      { name: "Кондитерська Умовна" },
      { saveAddress: true },
    );
    const [a, b] = [await orderOf(id), await orderOf(other!.id)];
    expect(a.clientId).toBe(created.id);
    expect(b.clientId).toBe(created.id);
    expect(a.addressId).toBe(b.addressId);
    expect(a.addressId).not.toBeNull();
    expect((await unclearOf(id)).join(" ")).not.toContain("Клієнта не визначено");
  });

  it("помилка адреси скасовує все: ні клієнта, ні змін у чернетці", async () => {
    const id = await telegramDraft(parsed({}, { recipient_name: null, recipient_phone: null }));
    const before = await orderOf(id);
    const count = await clientCount();
    await expect(
      createClientForDraft(t.db, manager(), id, { name: "Без отримувача" }, { saveAddress: true }),
    ).rejects.toThrow("потрібні отримувач і телефон");
    expect(await clientCount()).toBe(count);
    expect((await orderOf(id)).clientId).toBe(before.clientId);
    // Коли контакт заповнили у формі, отримувач і телефон беруться з нього.
    await createClientForDraft(
      t.db,
      manager(),
      id,
      { name: "Тепер з отримувачем", contactName: "Іван Умовний", phone: "067 000 00 03" },
      { saveAddress: true },
    );
    expect(await orderOf(id)).toMatchObject({
      recipientName: "Іван Умовний",
      recipientPhone: "+380670000003",
    });
  });

  it("чернетка з клієнтом, підтверджена чи відхилена: другого клієнта не створюємо", async () => {
    const id = await telegramDraft();
    await createClientForDraft(t.db, manager(), id, { name: "Перший Вигаданий" });
    const count = await clientCount();
    await expect(
      createClientForDraft(t.db, manager(), id, { name: "Другий Вигаданий" }),
    ).rejects.toThrow("вже є клієнт");
    expect(await loadDraftForNewClient(t.db, manager(), id)).toEqual({ state: "has_client" });

    const rejected = await telegramDraft();
    await rejectIntakeDraft(t.db, manager(), rejected);
    await expect(
      createClientForDraft(t.db, manager(), rejected, { name: "Третій Вигаданий" }),
    ).rejects.toThrow("вже немає");
    expect(await clientCount()).toBe(count);
  });

  it("права: дані чернетки й створення лише власникові та менеджерові", async () => {
    const id = await telegramDraft();
    for (const role of USER_ROLES) {
      if (role === "owner" || role === "manager") continue;
      await expect(loadDraftForNewClient(t.db, t.users[role], id), role).rejects.toThrow(
        ForbiddenError,
      );
      await expect(
        createClientForDraft(t.db, t.users[role], id, { name: "Чужий" }),
        role,
      ).rejects.toThrow(ForbiddenError);
    }
  });

  /** Сторінка «Новий клієнт» з чернетки: її розмітка. */
  const newClientHtml = async (draft: string) => {
    const element = (await NewClientPage({
      searchParams: Promise.resolve({ draft }),
    })) as ReactElement;
    return renderToStaticMarkup(element);
  };
  const editHtml = async (id: string, role: UserRole = "manager", query = {}) => {
    vi.mocked(requireUser).mockResolvedValue(t.users[role]);
    const element = (await EditOrderPage({
      params: Promise.resolve({ id }),
      searchParams: Promise.resolve(query),
    })) as ReactElement;
    return renderToStaticMarkup(element);
  };

  it("сторінки: поля заповнені, у посиланнях лише ідентифікатор чернетки", async () => {
    const id = await telegramDraft();
    const form = await newClientHtml(id);
    expect(form).toContain('value="Пекарня Вигадана"');
    expect(form).toContain('value="Петро Тестовий"');
    expect(form).toContain('value="+38 067 000 00 01"');
    expect(form).toContain(`name="draftId" value="${id}"`);
    expect(form).toContain("Зберегти адресу доставки в картці клієнта");
    expect(form).toContain("Пекарня Вигадана 40 кг");

    const edit = await editHtml(id);
    expect(edit).toContain(`href="/clients/new?draft=${id}"`);
    expect(edit).toContain("Створити клієнта з даних заявки");
  });

  it("дія форми повертає в чернетку, далі сторінка показує повідомлення, а форма нового клієнта не відкривається", async () => {
    const id = await telegramDraft();
    const form = new FormData();
    for (const [name, value] of Object.entries({
      draftId: id,
      name: "Ятка Придумана",
      regionPrefix: "АА",
      phone: "+38 067 000 00 01",
      contactName: "Петро Тестовий",
      saveAddress: "on",
    })) {
      form.set(name, value);
    }
    const target = await redirectOf(createClientAction(INITIAL_FORM_STATE, form));
    expect(target).toBe(`/orders/${id}/edit?client=created`);
    const order = await orderOf(id);
    expect(order.addressId).not.toBeNull();

    const edit = await editHtml(id, "manager", { client: "created" });
    expect(edit).toContain("Клієнта створено й додано в чернетку");
    expect(edit).toContain("Ятка Придумана");
    expect(edit).not.toContain("/clients/new?draft=");
    expect(await redirectOf(newClientHtml(id))).toBe(`/orders/${id}/edit`);

    const again = await createClientAction(INITIAL_FORM_STATE, form);
    expect(again).toMatchObject({ status: "error", values: { saveAddress: "on" } });
  });
});
