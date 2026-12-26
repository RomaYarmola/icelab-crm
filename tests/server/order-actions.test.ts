import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cancelAsDuplicateAction,
  clientAddressesAction,
  changeOrderPriceAction,
  createOrderAction,
  deleteDraftOrderAction,
  findDuplicateOrdersAction,
  loadMoreOrdersAction,
  orderPricingAction,
  searchClientsForOrderAction,
  repeatLastOrderAction,
  transitionOrderAction,
  updateOrderAction,
} from "@/app/(app)/orders/actions";
import { getDb } from "@/db/client";
import { clientAddresses, orderSources, orders } from "@/db/schema";
import { requireUser } from "@/server/auth";
import type { UserRole } from "@/server/permissions";
import { INITIAL_FORM_STATE, type FormState } from "@/utils/formState";
import { ORDER_DATE, type OrderTestContext, setupOrderTests } from "./order-helpers";

vi.mock("@/server/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/db/client", () => ({ getDb: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

const run = (
  action: (previous: FormState, data: FormData) => Promise<FormState>,
  fields: Record<string, string>,
) => action(INITIAL_FORM_STATE, form(fields));

/** Дія з redirect кидає службову помилку Next.js: дістаємо з неї адресу переходу. */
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

/** Зміна замовлення: успіх веде на картку (redirect), помилка повертає стан форми. */
async function save(fields: Record<string, string>): Promise<FormState> {
  try {
    return await run(updateOrderAction, fields);
  } catch (error) {
    if (!((error as { digest?: string }).digest ?? "").startsWith("NEXT_REDIRECT")) throw error;
    return { status: "success" };
  }
}

describe("серверні дії розділу «Замовлення»", () => {
  let t: OrderTestContext;
  const as = (role: UserRole) => vi.mocked(requireUser).mockResolvedValue(t.users[role]);

  let sourceId = "";

  beforeAll(async () => {
    t = await setupOrderTests();
    sourceId = (await t.db.select({ id: orderSources.id }).from(orderSources).limit(1))[0]!.id;
    // «Сьогодні» для перевірки дати (ТЗ 6.3): день перед датою тестових замовлень.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${ORDER_DATE}T06:00:00Z`));
  });
  afterAll(async () => {
    vi.useRealTimers();
    await t.ctx.client.close();
  });
  beforeEach(() => {
    vi.mocked(getDb).mockReturnValue(t.db as unknown as ReturnType<typeof getDb>);
    as("manager");
  });

  const row = async (id: string) => (await t.db.select().from(orders).where(eq(orders.id, id)))[0]!;
  const base = () => ({
    clientId: t.client.id,
    locationId: t.location,
    orderDate: ORDER_DATE,
    iceTypeId: t.ice16,
    kgSold: "30",
    deliveryMethod: "np",
    paymentKind: "fop",
    sourceId,
    npAddressPending: "on",
  });

  describe("створення і зміна", () => {
    it("менеджер створює замовлення: ціна з прайсу, надбавка, перехід на картку", async () => {
      const target = await redirectOf(
        run(createOrderAction, { ...base(), recipientPhone: "050 123 45 67", comment: "До 10:00" }),
      );
      const created = (await t.db.select().from(orders).where(eq(orders.comment, "До 10:00")))[0]!;
      expect(target).toBe(`/orders/${created.id}?created=1`);
      expect(created).toMatchObject({
        status: "draft",
        kgToProduce: "30.000",
        recipientPhone: "+380501234567",
        total: "2250.00",
      });
    });

    it("помилка введення повертається з введеним, без створення", async () => {
      const state = await run(createOrderAction, {
        ...base(),
        kgSold: "багато",
        comment: "Зберегти текст",
      });
      expect(state).toMatchObject({ status: "error", message: "Кілограми мають бути числом." });
      expect(state.values).toMatchObject({ comment: "Зберегти текст", kgSold: "багато" });
    });

    it("форма за ТЗ 6.3: оплата, джерело, кг, дата, адреса й телефон Нової Пошти (№4–№6, №10)", async () => {
      const error = async (fields: Record<string, string>) =>
        (await run(createOrderAction, { ...base(), recipientPhone: "0501234567", ...fields }))
          .message;
      expect(await error({ paymentKind: "" })).toBe("Оберіть спосіб оплати.");
      expect(await error({ sourceId: "" })).toBe("Оберіть джерело замовлення.");
      expect(await error({ kgSold: "0" })).toContain("Вкажіть кілограми льоду");
      expect(await error({ orderDate: "2026-11-12" })).toBe(
        "Дата замовлення не може бути ранішою за сьогоднішню.",
      );
      expect(await error({ npAddressPending: "" })).toContain("Адреса потребує уточнення");
      expect(await error({ recipientPhone: "" })).toContain("+380");
      expect(await error({ recipientPhone: "+48 501 234 567" })).toContain("+380");
      as("owner");
      // Власник може вчорашню дату, але не раніше.
      expect(await error({ orderDate: "2026-11-11" })).toBe(
        "Дата замовлення не може бути ранішою за вчорашню.",
      );
      await redirectOf(
        run(createOrderAction, {
          ...base(),
          recipientPhone: "0501234567",
          orderDate: "2026-11-12",
        }),
      );
    });

    it("зміна дати перевіряється лише тоді, коли її змінюють; спосіб оплати обов'язковий", async () => {
      const { id } = await t.create({ orderDate: "2026-11-01" });
      // Успішна зміна веде на картку замовлення, помилка лишає на формі.
      expect(
        await redirectOf(run(updateOrderAction, { id, orderDate: "2026-11-01", comment: "x" })),
      ).toBe(`/orders/${id}?saved=1`);
      expect((await save({ id, orderDate: "2026-11-02" })).message).toBe(
        "Дата замовлення не може бути ранішою за сьогоднішню.",
      );
      expect((await save({ id, paymentKind: "" })).message).toBe("Оберіть спосіб оплати.");
    });

    it("бокси із заявки без виду не обнуляються, поки менеджер їх не прибрав", async () => {
      const { id } = await t.create({ boxCount: 3 });
      expect((await save({ id, boxesJson: "[]", untypedBoxCount: "3", comment: "a" })).status).toBe(
        "success",
      );
      expect((await row(id)).boxCount).toBe(3);
      // Рядок прибрано: прихованого поля з кількістю немає.
      expect((await save({ id, boxesJson: "[]", comment: "b" })).status).toBe("success");
      expect((await row(id)).boxCount).toBe(0);
    });

    it("зміна на Нову Пошту чи її даних: адреса чи позначка й телефон +380 (D260)", async () => {
      const edit = (id: string, fields: Record<string, string>) =>
        save({ id, deliveryMethod: "np", ...fields });
      // Самовивіз → Нова Пошта.
      const pickup = await t.create({ deliveryMethod: "pickup" });
      expect((await edit(pickup.id, {})).message).toContain("Адреса потребує уточнення");
      expect((await edit(pickup.id, { npAddressPending: "on" })).message).toContain("+380");
      expect((await row(pickup.id)).deliveryMethod).toBe("pickup");
      expect(
        (await edit(pickup.id, { npAddressPending: "on", recipientPhone: "050 123 45 67" })).status,
      ).toBe("success");
      // Записаний телефон не стирають і не міняють на іноземний; позначку вдруге не питаємо.
      expect((await edit(pickup.id, { recipientPhone: "" })).message).toContain("+380");
      expect((await edit(pickup.id, { recipientPhone: "+48 501 234 567" })).message).toContain(
        "+380",
      );
      expect(
        await edit(pickup.id, { recipientPhone: "+380501234567", kgSold: "40" }),
      ).toMatchObject({ status: "success" });
      expect(await row(pickup.id)).toMatchObject({
        kgSold: "40.000",
        recipientPhone: "+380501234567",
      });
    });

    it("Нова Пошта без даних (старе замовлення, чернетка з бота) редагується, доки їх не чіпають", async () => {
      const { id } = await t.create({ deliveryMethod: "np" });
      expect(
        await save({
          id,
          deliveryMethod: "np",
          recipientPhone: "",
          kgSold: "40",
        }),
      ).toMatchObject({ status: "success" });
      expect(await row(id)).toMatchObject({ kgSold: "40.000", recipientPhone: null });
      // Телефон додають без позначки: адресу тут не змінювали.
      expect(await save({ id, recipientPhone: "0501234567" })).toMatchObject({
        status: "success",
      });
    });

    it("платник доставки зберігається при створенні й зміні, решта полів його не скидає (D408)", async () => {
      await redirectOf(
        run(createOrderAction, {
          ...base(),
          recipientPhone: "0501234567",
          npPayer: "ThirdPerson",
          comment: "платник",
        }),
      );
      const [created] = await t.db.select().from(orders).where(eq(orders.comment, "платник"));
      expect(created!.npPayer).toBe("ThirdPerson");
      const id = created!.id;
      for (const npPayer of ["Sender", "Recipient", "ThirdPerson"]) {
        expect(await save({ id, deliveryMethod: "np", npPayer })).toMatchObject({
          status: "success",
        });
        expect((await row(id)).npPayer).toBe(npPayer);
      }
      expect(await save({ id, kgSold: "40" })).toMatchObject({ status: "success" });
      expect((await row(id)).npPayer).toBe("ThirdPerson");
      expect((await save({ id, npPayer: "Хтось" })).message).toBe(
        "Оберіть, хто платить за доставку.",
      );
    });

    it("зміна замовлення читає кожне поле, яке надсилає форма (D408)", () => {
      const read = (path: string) => readFileSync(path, "utf8");
      const formNames = [
        ...read("src/components/ordersPage/OrderForm.tsx").matchAll(/\bname="(\w+)"/g),
      ].map((match) => match[1]!);
      expect(formNames).toContain("npPayer");
      const source = read("src/app/(app)/orders/actions.ts");
      const update = source.slice(
        source.indexOf("function readUpdateFields"),
        source.indexOf("export async function createOrderAction"),
      );
      // Ці три читає сама дія `updateOrderAction`.
      const byAction = ["id", "note", "npAddressPending"];
      const missed = formNames.filter(
        (name) => !byAction.includes(name) && !update.includes(`"${name}"`),
      );
      expect(missed).toEqual([]);
    });

    it("Нова Пошта: адресу прибирають лише з позначкою, телефон береться з нової адреси", async () => {
      const [address] = await t.db
        .insert(clientAddresses)
        .values({
          clientId: t.client.id,
          kind: "np_warehouse",
          label: "Склад",
          cityText: "Львів",
          recipientPhone: "+380671112233",
        })
        .returning();
      const { id } = await t.create({ deliveryMethod: "pickup" });
      // Телефон береться з вибраної адреси, поле телефону форма тоді не надсилає.
      expect(await save({ id, deliveryMethod: "np", addressId: address!.id })).toMatchObject({
        status: "success",
      });
      expect(await row(id)).toMatchObject({ recipientPhone: "+380671112233" });
      expect((await save({ id, addressId: "" })).message).toContain("Адреса потребує уточнення");
      expect(await save({ id, addressId: "", npAddressPending: "on" })).toMatchObject({
        status: "success",
      });
      expect((await row(id)).addressId).toBeNull();
    });

    it("«Змінити» клієнта без нового вибору: помилка, а не «Зміни збережено.»", async () => {
      const { id } = await t.create();
      expect(await save({ id, clientId: "", kgSold: "99" })).toMatchObject({
        status: "error",
        message: "Оберіть клієнта.",
      });
      expect(await row(id)).toMatchObject({ clientId: t.client.id, kgSold: "30.000" });
    });

    it("Нова Пошта: адреса власної доставки не приймається ні при створенні, ні при зміні", async () => {
      const [own] = await t.db
        .insert(clientAddresses)
        .values({
          clientId: t.client.id,
          kind: "delivery",
          cityText: "Київ",
          addressText: "вул. Б",
        })
        .returning();
      const wrong = "Ця адреса не для Нової Пошти";
      const phone = "050 123 45 67";
      const created = await run(createOrderAction, {
        ...base(),
        addressId: own!.id,
        recipientPhone: phone,
      });
      expect(created.message).toContain(wrong);

      const { id } = await t.create({ deliveryMethod: "our_delivery", addressId: own!.id });
      const switched = await save({
        id,
        deliveryMethod: "np",
        addressId: own!.id,
        recipientPhone: phone,
      });
      expect(switched.message).toContain(wrong);
      expect((await row(id)).deliveryMethod).toBe("our_delivery");

      // Старе замовлення з такою адресою редагується далі, доки адресу й спосіб не чіпають.
      await t.db.update(orders).set({ deliveryMethod: "np" }).where(eq(orders.id, id));
      expect(
        await save({
          id,
          deliveryMethod: "np",
          addressId: own!.id,
          kgSold: "40",
        }),
      ).toMatchObject({ status: "success" });
    });

    it("роль без права отримує відмову, а не збій", async () => {
      as("location_lead");
      expect(await run(createOrderAction, base())).toMatchObject({
        status: "error",
        message: "Недостатньо прав для цієї дії.",
      });
    });

    it("зміна з форми: надіслані поля міняються, порожні тексти очищаються, ціна «за прайсом»", async () => {
      const { id } = await t.create({ comment: "Старий" });
      expect(await save({ id, kgSold: "40", comment: "", price: "70" })).toMatchObject({
        status: "success",
      });
      expect(await row(id)).toMatchObject({
        kgSold: "40.000",
        comment: null,
        priceManual: true,
        total: "2800.00",
      });
      await save({ id, price: "" });
      expect(await row(id)).toMatchObject({ priceManual: false, total: "3000.00" });
    });

    it("зміна запакованого без примітки: повідомлення, з приміткою проходить", async () => {
      const { id } = await t.create();
      await run(transitionOrderAction, { id, to: "confirmed" });
      as("production");
      await run(transitionOrderAction, { id, to: "packed" });
      as("owner");
      expect((await save({ id, kgSold: "20" })).message).toContain("вкажіть причину");
      expect(await save({ id, kgSold: "20", note: "Клієнт зменшив" })).toMatchObject({
        status: "success",
      });
    });

    it("поганий ідентифікатор: «Замовлення не знайдено.»", async () => {
      expect((await save({ id: "x", kgSold: "1" })).message).toBe("Замовлення не знайдено.");
    });
  });

  describe("статуси, ціна, видалення, дублі", () => {
    it("перехід за формою, причина скасування обов'язкова", async () => {
      const { id } = await t.create();
      expect(await run(transitionOrderAction, { id, to: "confirmed" })).toMatchObject({
        status: "success",
      });
      expect((await row(id)).pricePerKgSnapshot).toBe("75.00");
      expect((await run(transitionOrderAction, { id, to: "cancelled" })).message).toBe(
        "Вкажіть причину скасування.",
      );
      expect((await run(transitionOrderAction, { id, to: "nonsense" })).message).toBe(
        "Оберіть, у який статус перевести замовлення.",
      );
      expect(
        await run(transitionOrderAction, { id, to: "cancelled", note: "Клієнт передумав" }),
      ).toMatchObject({ status: "success" });
    });

    it("ціну після підтвердження змінює лише власник з приміткою", async () => {
      const { id } = await t.create();
      await run(transitionOrderAction, { id, to: "confirmed" });
      expect(
        await run(changeOrderPriceAction, { id, pricePerKg: "70", note: "Знижка" }),
      ).toMatchObject({ status: "error", message: "Недостатньо прав для цієї дії." });
      as("owner");
      expect((await run(changeOrderPriceAction, { id, pricePerKg: "70", note: "" })).message).toBe(
        "Вкажіть причину зміни ціни.",
      );
      expect(
        await run(changeOrderPriceAction, { id, pricePerKg: "70", note: "Знижка" }),
      ).toMatchObject({ status: "success" });
      expect((await row(id)).pricePerKgSnapshot).toBe("70.00");
    });

    it("чернетку видаляє менеджер з переходом до списку, підтверджене ні", async () => {
      const draft = await t.create();
      expect(await redirectOf(run(deleteDraftOrderAction, { id: draft.id }))).toBe("/orders");
      const confirmed = await t.create();
      await run(transitionOrderAction, { id: confirmed.id, to: "confirmed" });
      expect((await run(deleteDraftOrderAction, { id: confirmed.id })).message).toContain(
        "лише чернетку",
      );
    });

    it("«Це дубль»: скасування з переходом до першого замовлення", async () => {
      const first = await t.create();
      const second = await t.create();
      expect(
        await redirectOf(run(cancelAsDuplicateAction, { id: second.id, originalId: first.id })),
      ).toBe(`/orders/${first.id}`);
      expect(await row(second.id)).toMatchObject({ status: "cancelled", duplicateOf: first.id });
    });
  });

  describe("читання для екранів", () => {
    it("«Показати ще»: частина списку, помилки без збою, відмова ролі", async () => {
      const first = await loadMoreOrdersAction({ offset: 0 });
      expect(first.ok && first.page.items.length).toBeGreaterThan(0);
      expect(await loadMoreOrdersAction({ offset: 0, statuses: ["x"] })).toEqual({
        ok: false,
        message: "Невідомий статус.",
      });
      expect((await loadMoreOrdersAction({ offset: -1 })).ok).toBe(false);
      as("production");
      expect(await loadMoreOrdersAction({ offset: 0 })).toEqual({
        ok: false,
        message: "Недостатньо прав для цієї дії.",
      });
    });

    it("форма: пошук клієнта, адреси й ціна з надбавкою; помилки дають порожньо", async () => {
      expect((await searchClientsForOrderAction("Кафе Тест")).map((c) => c.id)).toContain(
        t.client.id,
      );
      expect(await searchClientsForOrderAction("х")).toEqual([]);
      expect(await clientAddressesAction(t.client.id)).toBeInstanceOf(Array);
      expect(await clientAddressesAction("ні")).toEqual([]);
      expect(
        await orderPricingAction({
          clientId: t.client.id,
          iceTypeId: t.ice16,
          locationId: t.location,
          orderDate: ORDER_DATE,
          deliveryMethod: "np",
        }),
      ).toMatchObject({ source: "default", pricePerKg: "75.00", markupPercent: 0 });
      expect(
        await orderPricingAction({ clientId: "ні", locationId: t.location, orderDate: ORDER_DATE }),
      ).toBeNull();
      as("accountant");
      expect(await searchClientsForOrderAction("Кафе Тест")).toEqual([]);
      expect(
        await orderPricingAction({
          clientId: t.client.id,
          locationId: t.location,
          orderDate: ORDER_DATE,
        }),
      ).toBeNull();
    });

    it("підказки: дублі й «як минулого разу», помилки дають порожній результат", async () => {
      await t.create({ orderDate: "2026-12-10" });
      const found = await findDuplicateOrdersAction({
        clientId: t.client.id,
        orderDate: "2026-12-10",
        iceTypeId: t.ice16,
      });
      expect(found.length).toBeGreaterThan(0);
      expect(await findDuplicateOrdersAction({ clientId: "ні", orderDate: "2026-12-10" })).toEqual(
        [],
      );
      expect(await repeatLastOrderAction(t.client.id)).toMatchObject({ iceTypeId: t.ice16 });
      expect(await repeatLastOrderAction("ні")).toBeNull();
      as("accountant");
      expect(
        await findDuplicateOrdersAction({ clientId: t.client.id, orderDate: "2026-12-10" }),
      ).toEqual([]);
      expect(await repeatLastOrderAction(t.client.id)).toBeNull();
    });
  });
});
