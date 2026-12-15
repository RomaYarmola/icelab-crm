import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { clientAddresses, orders } from "@/db/schema";
import { transitionOrder } from "@/server/order-status";
import { updateOrder } from "@/server/orders";
import { listProductionQueue } from "@/server/production";
import { ORDER_DATE, type OrderTestContext, setupOrderTests } from "./order-helpers";

/**
 * Замовлення, що прийшло з бота як Нова Пошта з вільним текстом, а менеджер змінив на власну доставку
 * з адресою клієнта (D300): цех, водій і карта мають показувати вибрану адресу, а не текст заявки.
 */
describe("вільний текст адреси й вибрана адреса (D300)", () => {
  let t: OrderTestContext;
  let ownAddressId: string;
  let npAddressId: string;

  beforeAll(async () => {
    t = await setupOrderTests();
    const [own] = await t.db
      .insert(clientAddresses)
      .values({
        clientId: t.client.id,
        kind: "delivery",
        cityText: "Київ",
        addressText: "вул. Хрещатик, 1",
      })
      .returning();
    ownAddressId = own!.id;
    const [np] = await t.db
      .insert(clientAddresses)
      .values({
        clientId: t.client.id,
        kind: "np_warehouse",
        cityText: "Львів",
        npWarehouseNumber: "5",
      })
      .returning();
    npAddressId = np!.id;
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });

  const row = async (id: string) => (await t.db.select().from(orders).where(eq(orders.id, id)))[0]!;
  /** Чернетка «з бота»: Нова Пошта і вільний текст замість адреси. */
  const botDraft = async () => {
    const { id } = await t.create({});
    await t.db
      .update(orders)
      .set({ deliveryMethod: "np", deliveryText: "Київ, відділення № 63" })
      .where(eq(orders.id, id));
    return id;
  };
  const productionCard = async (id: string) =>
    (await listProductionQueue(t.db, t.users.production, { date: ORDER_DATE })).cards.find(
      (card) => card.id === id,
    )!;

  it("зміна Нової Пошти на власну доставку з адресою прибирає старий текст, цех показує адресу", async () => {
    const id = await botDraft();
    // Те, що надсилала форма до D306: спосіб і адреса зі списку, без поля «Адреса текстом».
    await updateOrder(t.db, t.users.manager, id, {
      deliveryMethod: "our_delivery",
      addressId: ownAddressId,
    });
    expect((await row(id)).deliveryText).toBeNull();

    await transitionOrder(t.db, t.users.manager, id, "confirmed");
    const card = await productionCard(id);
    expect(card.deliveryPlace).toBe("Київ, вул. Хрещатик, 1");
    expect(card.mapQuery).toBe("вул. Хрещатик, 1, Київ");
  });

  it("уже збережене замовлення зі старим текстом теж показує адресу, дані чистити не треба", async () => {
    const id = await botDraft();
    await t.db
      .update(orders)
      .set({ deliveryMethod: "our_delivery", addressId: ownAddressId })
      .where(eq(orders.id, id));
    expect((await row(id)).deliveryText).toBe("Київ, відділення № 63");
    await transitionOrder(t.db, t.users.manager, id, "confirmed");

    const card = await productionCard(id);
    expect(card.deliveryPlace).toBe("Київ, вул. Хрещатик, 1");
    expect(card.mapQuery).toBe("вул. Хрещатик, 1, Київ");
  });

  it("інша правка без зміни способу чи адреси текст не чіпає", async () => {
    const id = await botDraft();
    await t.db
      .update(orders)
      .set({ deliveryMethod: "our_delivery", addressId: ownAddressId })
      .where(eq(orders.id, id));
    // Форма надсилає спосіб і адресу завжди, але вони ті самі, що були.
    await updateOrder(t.db, t.users.manager, id, {
      deliveryMethod: "our_delivery",
      addressId: ownAddressId,
      kgSold: 40,
    });
    expect((await row(id)).deliveryText).toBe("Київ, відділення № 63");
  });

  it("інша адреса Нової Пошти теж прибирає текст заявки", async () => {
    const id = await botDraft();
    await updateOrder(t.db, t.users.manager, id, { addressId: npAddressId });
    expect(await row(id)).toMatchObject({ deliveryMethod: "np", deliveryText: null });
  });

  it("текст, заданий у цій самій правці, лишається", async () => {
    const id = await botDraft();
    await updateOrder(t.db, t.users.manager, id, {
      deliveryMethod: "our_delivery",
      addressId: ownAddressId,
      deliveryText: "Заїзд з двору",
    });
    expect((await row(id)).deliveryText).toBe("Заїзд з двору");
  });

  it("без вибраної адреси текст лишається: іншого опису місця немає", async () => {
    const id = await botDraft();
    await updateOrder(t.db, t.users.manager, id, { deliveryMethod: "our_delivery" });
    expect((await row(id)).deliveryText).toBe("Київ, відділення № 63");
    await transitionOrder(t.db, t.users.manager, id, "confirmed");
    expect((await productionCard(id)).deliveryPlace).toBe("Київ, відділення № 63");
  });

  it("автобус і «Інше»: у формі є «Адреса текстом», вона й головніша за адресу клієнта", async () => {
    const id = await botDraft();
    await updateOrder(t.db, t.users.manager, id, {
      deliveryMethod: "bus",
      addressId: ownAddressId,
      deliveryText: "Автостанція, платформа 3",
    });
    expect((await row(id)).deliveryText).toBe("Автостанція, платформа 3");
    await transitionOrder(t.db, t.users.manager, id, "confirmed");
    expect((await productionCard(id)).deliveryPlace).toBe("Автостанція, платформа 3");
  });
});

/**
 * Разова адреса власної доставки (D306): клієнт без збережених адрес чи адреса, що не потрібна в
 * картці. Форма дає для власної доставки поле «Адреса для цього замовлення»; список і текст
 * замінюють один одного, тож у замовленні лишається щось одне.
 */
describe("разова адреса власної доставки (D306)", () => {
  let t: OrderTestContext;
  let ownAddressId: string;

  beforeAll(async () => {
    t = await setupOrderTests();
    const [own] = await t.db
      .insert(clientAddresses)
      .values({
        clientId: t.client.id,
        kind: "delivery",
        cityText: "Київ",
        addressText: "вул. Хрещатик, 1",
      })
      .returning();
    ownAddressId = own!.id;
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });

  const row = async (id: string) => (await t.db.select().from(orders).where(eq(orders.id, id)))[0]!;
  const productionCard = async (id: string) =>
    (await listProductionQueue(t.db, t.users.production, { date: ORDER_DATE })).cards.find(
      (card) => card.id === id,
    )!;

  it("нове замовлення з текстом без адреси зі списку: цех і карта беруть текст", async () => {
    const { id } = await t.create({
      deliveryMethod: "our_delivery",
      deliveryText: "Київ, вул. Разова, 7",
    });
    expect(await row(id)).toMatchObject({
      deliveryMethod: "our_delivery",
      addressId: null,
      deliveryText: "Київ, вул. Разова, 7",
    });
    await transitionOrder(t.db, t.users.manager, id, "confirmed");
    const card = await productionCard(id);
    expect(card.deliveryPlace).toBe("Київ, вул. Разова, 7");
    expect(card.mapQuery).toBe("Київ, вул. Разова, 7");
  });

  it("адресу зі списку замінили текстом (форма надсилає порожню адресу й текст)", async () => {
    const { id } = await t.create({ deliveryMethod: "our_delivery", addressId: ownAddressId });
    await updateOrder(t.db, t.users.manager, id, {
      deliveryMethod: "our_delivery",
      addressId: null,
      deliveryText: "Львів, вул. Одноразова, 3",
    });
    expect(await row(id)).toMatchObject({
      addressId: null,
      deliveryText: "Львів, вул. Одноразова, 3",
    });
    await transitionOrder(t.db, t.users.manager, id, "confirmed");
    expect((await productionCard(id)).deliveryPlace).toBe("Львів, вул. Одноразова, 3");
  });

  it("текст замінили адресою зі списку (форма надсилає адресу й порожній текст)", async () => {
    const { id } = await t.create({
      deliveryMethod: "our_delivery",
      deliveryText: "Київ, вул. Разова, 7",
    });
    await updateOrder(t.db, t.users.manager, id, {
      deliveryMethod: "our_delivery",
      addressId: ownAddressId,
      deliveryText: null,
    });
    expect(await row(id)).toMatchObject({ addressId: ownAddressId, deliveryText: null });
    await transitionOrder(t.db, t.users.manager, id, "confirmed");
    expect((await productionCard(id)).deliveryPlace).toBe("Київ, вул. Хрещатик, 1");
  });
});
