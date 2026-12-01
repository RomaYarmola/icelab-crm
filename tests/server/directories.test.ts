import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { clientStatuses, iceTypes, orders } from "@/db/schema";
import { getClientFormOptions } from "@/server/client-options";
import {
  addDirectoryItem,
  listDirectories,
  moveDirectoryItem,
  renameDirectoryItem,
  setDirectoryItemHidden,
} from "@/server/directories";
import { ValidationError } from "@/server/errors";
import { ForbiddenError } from "@/server/guards";
import { updateOrder } from "@/server/orders";
import { USER_ROLES } from "@/server/permissions";
import { loadDictionaries } from "@/server/intake/prompt";
import { type OrderTestContext, setupOrderTests } from "./order-helpers";

describe("довідники власника (B18, D247, D248)", () => {
  let t: OrderTestContext;

  beforeAll(async () => {
    t = await setupOrderTests();
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });

  const directory = async (kind: string) =>
    (await listDirectories(t.db, t.users.owner)).find((d) => d.kind === kind)!;
  const names = async (kind: string) => (await directory(kind)).items.map((item) => item.name);

  it("лише власник: інші ролі не читають і не змінюють", async () => {
    for (const role of USER_ROLES.filter((r) => r !== "owner")) {
      await expect(listDirectories(t.db, t.users[role]), role).rejects.toThrow(ForbiddenError);
      await expect(
        addDirectoryItem(t.db, t.users[role], "ice_types", { name: "Чужий" }),
        role,
      ).rejects.toThrow(ForbiddenError);
    }
  });

  it("п'ять довідників у порядку вибору, службові значення позначені", async () => {
    const all = await listDirectories(t.db, t.users.owner);
    expect(all.map((d) => d.kind)).toEqual([
      "ice_types",
      "box_types",
      "order_sources",
      "client_statuses",
      "client_applications",
    ]);
    const statuses = await directory("client_statuses");
    expect(statuses.items[0]).toMatchObject({ name: "Активний", isService: true });
    const sources = await directory("order_sources");
    expect(
      sources.items
        .filter((i) => i.isService)
        .map((i) => i.code)
        .sort(),
    ).toEqual(["site", "telegram"]);
  });

  it("нове значення: код створює система, у кінці списку, дубль назви не можна", async () => {
    const { id } = await addDirectoryItem(t.db, t.users.owner, "ice_types", {
      name: " Пелети 9 мм ",
    });
    const [row] = await t.db.select().from(iceTypes).where(eq(iceTypes.id, id));
    expect(row).toMatchObject({ name: "Пелети 9 мм", isActive: true });
    expect(row!.code).toMatch(/^ice-[0-9a-f]{8}$/);
    expect((await names("ice_types")).at(-1)).toBe("Пелети 9 мм");
    await expect(
      addDirectoryItem(t.db, t.users.owner, "ice_types", { name: "пелети 9 ММ" }),
    ).rejects.toThrow(ValidationError);
    await expect(
      addDirectoryItem(t.db, t.users.owner, "ice_types", { name: "  " }),
    ).rejects.toThrow(ValidationError);
  });

  it("тара: вид, місткість і об'єм; некоректні числа відхиляються", async () => {
    await addDirectoryItem(t.db, t.users.owner, "box_types", {
      name: "Великий 80 л",
      box: { kind: "ice", capacityKg: "55,5", volumeL: "80" },
    });
    const item = (await directory("box_types")).items.find((i) => i.name === "Великий 80 л")!;
    expect(item.box).toEqual({ kind: "ice", capacityKg: "55.500", volumeL: 80 });
    await expect(
      addDirectoryItem(t.db, t.users.owner, "box_types", {
        name: "Поганий",
        box: { capacityKg: "-1" },
      }),
    ).rejects.toThrow(ValidationError);
  });

  it("перейменування: нова назва, код не змінюється, дубль не можна", async () => {
    const item = (await directory("client_applications")).items[0]!;
    await renameDirectoryItem(t.db, t.users.owner, "client_applications", item.id, "Кейтеринг");
    const after = (await directory("client_applications")).items.find((i) => i.id === item.id)!;
    expect(after).toMatchObject({ name: "Кейтеринг", code: item.code });
    const other = (await directory("client_applications")).items[1]!;
    await expect(
      renameDirectoryItem(t.db, t.users.owner, "client_applications", other.id, "кейтеринг"),
    ).rejects.toThrow(ValidationError);
    // Службове значення перейменувати можна.
    const active = (await directory("client_statuses")).items[0]!;
    await renameDirectoryItem(t.db, t.users.owner, "client_statuses", active.id, "Працює");
    await renameDirectoryItem(t.db, t.users.owner, "client_statuses", active.id, "Активний");
  });

  it("приховати: зникає з вибору, у записі лишається; службові й останнє приховати не можна", async () => {
    const ice3 = (await directory("ice_types")).items.find((i) => i.code === "3mm")!;
    await setDirectoryItemHidden(t.db, t.users.owner, "ice_types", ice3.id, true);
    const options = await getClientFormOptions(t.db, t.users.manager);
    expect(options.iceTypes.map((o) => o.id)).not.toContain(ice3.id);
    // Запис, у якому вже стоїть прихований тип, бачить його у виборі.
    const kept = await getClientFormOptions(t.db, t.users.manager, [ice3.id]);
    expect(kept.iceTypes.map((o) => o.id)).toContain(ice3.id);
    // Бот прихованого типу не пропонує (D248).
    expect((await loadDictionaries(t.db)).iceTypes.map((i) => i.code)).not.toContain("3mm");

    const active = (await directory("client_statuses")).items.find((i) => i.code === "active")!;
    await expect(
      setDirectoryItemHidden(t.db, t.users.owner, "client_statuses", active.id, true),
    ).rejects.toThrow(/потрібне системі/);
    const own = (await directory("box_types")).items.find((i) => i.isService);
    if (own) {
      await expect(
        setDirectoryItemHidden(t.db, t.users.owner, "box_types", own.id, true),
      ).rejects.toThrow(ValidationError);
    }

    const statuses = (await directory("client_statuses")).items.filter((i) => !i.isService);
    for (const status of statuses) {
      await setDirectoryItemHidden(t.db, t.users.owner, "client_statuses", status.id, true);
    }
    const [left] = await t.db
      .select()
      .from(clientStatuses)
      .where(eq(clientStatuses.isActive, true));
    expect(left!.code).toBe("active");
    await setDirectoryItemHidden(t.db, t.users.owner, "ice_types", ice3.id, false);
    expect((await directory("ice_types")).items.find((i) => i.id === ice3.id)!.isActive).toBe(true);
  });

  it("замовлення з прихованим типом льоду можна редагувати, новий з прихованим ні", async () => {
    const order = await t.create({ iceTypeId: t.ice3 });
    await setDirectoryItemHidden(t.db, t.users.owner, "ice_types", t.ice3, true);
    await updateOrder(t.db, t.users.manager, order.id, { iceTypeId: t.ice3, kgSold: 35 });
    const [row] = await t.db.select().from(orders).where(eq(orders.id, order.id));
    expect(row!.kgSold).toBe("35.000");
    await expect(t.create({ iceTypeId: t.ice3 })).rejects.toThrow(/приховано/);
    await setDirectoryItemHidden(t.db, t.users.owner, "ice_types", t.ice3, false);
  });

  it("порядок: вгору й вниз, крайні не рухаються, списки вибору в новому порядку", async () => {
    const before = await names("ice_types");
    const second = (await directory("ice_types")).items[1]!;
    await moveDirectoryItem(t.db, t.users.owner, "ice_types", second.id, "up");
    const after = await names("ice_types");
    expect(after[0]).toBe(before[1]);
    expect(after[1]).toBe(before[0]);
    const first = (await directory("ice_types")).items[0]!;
    await moveDirectoryItem(t.db, t.users.owner, "ice_types", first.id, "up");
    expect(await names("ice_types")).toEqual(after);
    const options = await getClientFormOptions(t.db, t.users.manager);
    expect(options.iceTypes.map((o) => o.name)).toEqual(
      (await directory("ice_types")).items.filter((i) => i.isActive).map((i) => i.name),
    );
  });

  it("невідомий довідник і чужий ідентифікатор відхиляються", async () => {
    await expect(
      addDirectoryItem(t.db, t.users.owner, "regions", { name: "Нова" }),
    ).rejects.toThrow(ValidationError);
    await expect(
      renameDirectoryItem(t.db, t.users.owner, "ice_types", crypto.randomUUID(), "Х"),
    ).rejects.toThrow(/не знайдено/);
  });
});
