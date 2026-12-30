import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { clientAddresses, orders } from "@/db/schema";
import { addAddress, deleteAddress, updateAddress } from "@/server/client-details";
import { getClient } from "@/server/clients";
import { pickSavedAddress } from "@/server/intake/saved-address";
import { repeatLastOrder } from "@/server/order-duplicates";
import { listClientAddressOptions } from "@/server/order-form";
import { createSchedule, deleteSchedule } from "@/server/order-schedules";
import { transitionOrder } from "@/server/order-status";
import { getOrder, updateOrder } from "@/server/orders";
import { makeClient } from "../db/helpers";
import { type OrderTestContext, setupOrderTests } from "./order-helpers";

/** Видалення адреси, яка вже записана в замовленнях (D457). */
describe("видалення адреси клієнта з замовленнями", () => {
  let t: OrderTestContext;
  beforeAll(async () => {
    t = await setupOrderTests();
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });

  const setup = async () => {
    const client = await makeClient(t.db);
    const add = (label: string) =>
      addAddress(t.db, t.users.manager, client.id, {
        label,
        kind: "delivery",
        cityText: "Луцьк",
        addressText: `вул. ${label}, 1`,
      });
    const old = await add("Стара");
    const next = await add("Нова");
    const order = await t.create({
      clientId: client.id,
      deliveryMethod: "our_delivery",
      addressId: old.id,
    });
    return { client, old, next, order };
  };
  const rowOf = async (id: string) =>
    (await t.db.select().from(clientAddresses).where(eq(clientAddresses.id, id)))[0];

  it("база не дає стерти таку адресу, а «Видалити адресу» прибирає її з картки", async () => {
    const { client, old, next, order } = await setup();
    // Саме це раніше давало «Щось пішло не так».
    await expect(
      t.db.delete(clientAddresses).where(eq(clientAddresses.id, old.id)),
    ).rejects.toThrow();

    await deleteAddress(t.db, t.users.manager, old.id);
    const card = await getClient(t.db, t.users.manager, client.id);
    expect(card!.addresses.map((a) => [a.id, a.isDefault])).toEqual([[next.id, true]]);
    expect((await rowOf(old.id))!.removedAt).not.toBeNull();

    // Замовлення лишилось зі своєю адресою, і його можна редагувати далі.
    expect((await getOrder(t.db, t.users.manager, order.id))!.addressId).toBe(old.id);
    await updateOrder(t.db, t.users.manager, order.id, {
      comment: "Подзвонити",
      addressId: old.id,
    });
    const [saved] = await t.db.select().from(orders).where(eq(orders.id, order.id));
    expect(saved).toMatchObject({ addressId: old.id, comment: "Подзвонити" });
  });

  it("видалену адресу не вибрати, не змінити, не видалити вдруге; бот і повтор її не беруть", async () => {
    const { client, old } = await setup();
    expect(await pickSavedAddress(t.db, client.id, "доставка на Стара")).not.toBeNull();
    expect((await repeatLastOrder(t.db, t.users.manager, client.id))!.addressId).toBe(old.id);
    await deleteAddress(t.db, t.users.manager, old.id);

    const options = await listClientAddressOptions(t.db, t.users.manager, client.id);
    expect(options.find((a) => a.id === old.id)?.isRemoved).toBe(true);
    expect(options.filter((a) => !a.isRemoved)).toHaveLength(1);
    expect(await pickSavedAddress(t.db, client.id, "доставка на Стара")).toBeNull();
    expect((await repeatLastOrder(t.db, t.users.manager, client.id))!.addressId).toBeNull();
    await expect(deleteAddress(t.db, t.users.manager, old.id)).rejects.toThrow("не знайдено");
    await expect(
      updateAddress(t.db, t.users.manager, old.id, {
        label: "Х",
        kind: "delivery",
        addressText: "х",
      }),
    ).rejects.toThrow("не знайдено");
  });

  it("єдину адресу видалили: наступна додана стає адресою за замовчуванням", async () => {
    const { client, old, next } = await setup();
    await deleteAddress(t.db, t.users.manager, old.id);
    await deleteAddress(t.db, t.users.manager, next.id);
    // Без замовлень адреса стирається повністю.
    expect(await rowOf(next.id)).toBeUndefined();
    const added = await addAddress(t.db, t.users.manager, client.id, {
      label: "Третя",
      kind: "delivery",
      addressText: "вул. Третя, 3",
    });
    expect((await rowOf(added.id))!.isDefault).toBe(true);
  });

  it("на адресу є чинний графік: зрозуміла відмова, після видалення графіка можна", async () => {
    const { old, order } = await setup();
    await transitionOrder(t.db, t.users.owner, order.id, "confirmed");
    const { scheduleId } = await createSchedule(t.db, t.users.manager, order.id, {
      weekdays: [1],
    });
    await expect(deleteAddress(t.db, t.users.manager, old.id)).rejects.toThrow(
      "регулярні замовлення",
    );
    await deleteSchedule(t.db, t.users.manager, scheduleId);
    await deleteAddress(t.db, t.users.manager, old.id);
    expect((await rowOf(old.id))!.removedAt).not.toBeNull();
  });
});
