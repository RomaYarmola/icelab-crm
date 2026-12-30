import { eq } from "drizzle-orm";
import { LOCATION_PENDING_NOTE, QUICK_ORDER_NOTE, REPEAT_CONTACT_NOTE } from "@/constants/intake";
import { changeBoxPrice } from "@/server/product-prices";
import { createProduct } from "@/server/products";
import { updateOrder } from "@/server/orders";
import { listIntakeDrafts } from "@/server/intake/drafts";
import { transitionOrder } from "@/server/order-status";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/leads/site/route";
import {
  boxTypes,
  clientContacts,
  clients,
  orderBoxes,
  orderItems,
  orders,
  profiles,
  siteLeads,
} from "@/db/schema";
import {
  dedupeKey,
  locationFromText,
  methodFromText,
  npKindFromText,
  isConsultation,
  receiveSiteLead,
  summarizeItems,
} from "@/server/intake/site-lead";
import { isSiteRequest, LEAD_SECRET_HEADER } from "@/server/intake/site-auth";
import { type OrderTestContext, setupOrderTests } from "./order-helpers";

const NOW = new Date("2034-08-10T09:00:00Z");

const lead = (overrides: Record<string, unknown> = {}) => ({
  lead: {
    type: "замовлення",
    name: "Коваль Олена",
    phone: "050 123 45 67",
    messenger: "Viber",
    delivery: "Самовивіз зі складу у Києві",
    comment: "Подзвоніть заздалегідь",
    items: [{ title: "Гранули 16 мм", quantity: 40, unit: "кг", price: 75 }],
    ...overrides,
  },
  message: "Нова заявка з сайту",
  receivedAt: NOW.toISOString(),
});

/** Типи льоду як у довіднику після `db:seed` (D242). */
const ICE = [
  { code: "2mm", name: "2 мм" },
  { code: "3mm", name: "3 мм" },
  { code: "16mm", name: "16 мм" },
  { code: "19mm", name: "19 мм" },
  { code: "block", name: "Блок" },
];

describe("заявки з сайту (B11, PR 4)", () => {
  let t: OrderTestContext;
  let phoneCounter = 0;
  const uniquePhone = () => `+38067${String((phoneCounter += 1)).padStart(7, "0")}`;
  beforeAll(async () => {
    t = await setupOrderTests();
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });
  beforeEach(async () => {
    await t.db.delete(siteLeads);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("допоміжні: спосіб отримання, локація, позиції, ключ дубліката", () => {
    expect(methodFromText("Самовивіз зі складу")).toBe("pickup");
    expect(methodFromText("Нова пошта, відділення 5")).toBe("np");
    // Власна доставка за адресою; автобус і невідоме дають null, менеджер обирає вручну.
    expect(methodFromText("Доставка кур'єром")).toBe("our_delivery");
    expect(methodFromText("автобус")).toBeNull();
    expect(methodFromText("не знаю")).toBeNull();
    expect(npKindFromText("Нова пошта, відділення 5")).toBe("warehouse");
    expect(npKindFromText("Нова пошта, кур'єром на адресу")).toBe("courier");
    expect(methodFromText(undefined)).toBeNull();
    expect(locationFromText("Самовивіз зі складу у Львові")).toBe("lviv");
    expect(locationFromText("Доставка")).toBe("kyiv");
    expect(
      summarizeItems(
        [
          { title: "Гранули 16мм", quantity: "20,5", unit: "кг" },
          { title: "Гранули 16 мм", quantity: 10, unit: "кг" },
          { title: "Бокс 46 л", quantity: 2, unit: "шт" },
        ],
        ICE,
      ),
    ).toEqual({
      kg: 30.5,
      ice: "16mm",
      extra: [],
      products: [],
      rest: ["Бокс 46 л × 2 шт"],
    });
    // Різні види льоду не змішуємо: кожен зі своїми кілограмами (D269).
    const mixed = summarizeItems(
      [
        { title: "3 мм", quantity: 10, unit: "кг" },
        { title: "19 мм", quantity: 5, unit: "кг" },
        { title: "3 мм", quantity: 2, unit: "кг" },
      ],
      ICE,
    );
    expect(mixed).toMatchObject({
      kg: 12,
      ice: "3mm",
      extra: [{ ice_type: "19mm", kg_sold: 5 }],
      rest: [],
    });
    // Товар потрапляє в замовлення, лише коли такий є в довіднику CRM (та сама назва й одиниця).
    const catalog = [{ code: "set", name: "Набір «Свято»", unit: "шт" }];
    expect(
      summarizeItems(
        [
          { title: "набір  Свято", quantity: 2, unit: "шт" },
          { title: "Апарат", quantity: 1, unit: "шт" },
          { title: "Набір, 16 мм", quantity: 3, unit: "шт" },
          { title: "Харчовий лід", quantity: 5, unit: "кг" },
        ],
        ICE,
        catalog,
      ),
    ).toMatchObject({
      ice: null,
      products: [{ product_code: "set", qty: 2 }],
      rest: ["Апарат × 1 шт", "Набір, 16 мм × 3 шт", "Харчовий лід × 5 кг"],
    });
    // Нові типи (D242): 2 мм і лід блоками; «12 мм» не стає двомілімітровим.
    expect(summarizeItems([{ title: "Гранули 2мм", quantity: 5, unit: "кг" }], ICE).ice).toBe(
      "2mm",
    );
    expect(
      summarizeItems([{ title: "Сухий лід, блок", quantity: 8, unit: "кг" }], ICE),
    ).toMatchObject({
      ice: "block",
      kg: 8,
    });
    expect(
      summarizeItems([{ title: "Гранули 12 мм", quantity: 5, unit: "кг" }], ICE).ice,
    ).toBeNull();
    // Новий тип з довідника (D248) розпізнається без змін коду, прихованого в списку немає.
    const withNew = [...ICE, { code: "ice-a1b2c3d4", name: "Пелети 9 мм" }];
    expect(summarizeItems([{ title: "Лід 9мм", quantity: 4, unit: "кг" }], withNew).ice).toBe(
      "ice-a1b2c3d4",
    );
    expect(summarizeItems([{ title: "Блоки", quantity: 4, unit: "кг" }], ICE).ice).toBe("block");
    expect(
      summarizeItems([{ title: "Сухий лід, блок", quantity: 8, unit: "кг" }], ICE.slice(0, 4)).ice,
    ).toBeNull();
    const a = dedupeKey("+380501234567", new Date("2034-08-10T09:01:00Z"));
    expect(dedupeKey("+380501234567", new Date("2034-08-10T09:09:00Z"))).toBe(a);
    expect(dedupeKey("+380501234567", new Date("2034-08-10T09:11:00Z"))).not.toBe(a);
    expect(dedupeKey("+380509999999", new Date("2034-08-10T09:01:00Z"))).not.toBe(a);
  });

  it("секрет сайту: без налаштованого, без заголовка й з чужим доступу немає", () => {
    const req = (secret?: string) =>
      new Request("http://x/api/leads/site", {
        method: "POST",
        headers: secret ? { [LEAD_SECRET_HEADER]: secret } : {},
      });
    vi.stubEnv("LEAD_SITE_SECRET", "");
    expect(isSiteRequest(req("anything"))).toBe(false);
    vi.stubEnv("LEAD_SITE_SECRET", "right-secret");
    expect(isSiteRequest(req())).toBe(false);
    expect(isSiteRequest(req("other-secret-xx"))).toBe(false);
    expect(isSiteRequest(req("right-secret"))).toBe(true);
  });

  it("приймач: 401 без секрету, 400 для не JSON, 422 для поганого телефону, нічого не пишеться", async () => {
    vi.stubEnv("LEAD_SITE_SECRET", "right-secret");
    const post = (body: string, secret?: string) =>
      POST(
        new Request("http://x/api/leads/site", {
          method: "POST",
          headers: secret ? { [LEAD_SECRET_HEADER]: secret } : {},
          body,
        }),
      );
    expect((await post("{}")).status).toBe(401);
    expect((await post("{}", "wrong-secret")).status).toBe(401);
    expect((await post("не json", "right-secret")).status).toBe(400);
    expect((await post(JSON.stringify({ lead: {} }), "right-secret")).status).toBe(400);
    expect(await t.db.select().from(siteLeads)).toHaveLength(0);
  });

  it("заявка стає чернеткою із сайту: джерело, лід і кілограми, коментар, одержувач, клієнт «Новий клієнт», нового клієнта не створено", async () => {
    const real = (await t.db.select().from(clients)).filter((c) => !c.isPlaceholder).length;
    const result = await receiveSiteLead(t.db, lead({ phone: uniquePhone() }), { now: NOW });
    expect(result).toMatchObject({ ok: true, duplicate: false });
    if (!result.ok) return;
    const [order] = await t.db.select().from(orders).where(eq(orders.id, result.draftId));
    expect(order).toMatchObject({
      status: "draft",
      kgSold: "40.000",
      deliveryMethod: "pickup",
      recipientName: "Коваль Олена",
    });
    expect(order!.comment).toContain("Подзвоніть заздалегідь");
    expect(order!.comment).toContain("Месенджер: Viber");
    expect(order!.draftPayload).toMatchObject({ source: "site", isPlaceholder: true });
    expect(order!.iceTypeId).not.toBeNull();
    expect(order!.sourceId).not.toBeNull();
    const [owner] = await t.db.select().from(profiles).where(eq(profiles.id, order!.createdBy!));
    expect(owner!.role).toBe("owner");
    // Справжні клієнти не створюються (лише службовий «Новий клієнт»).
    expect((await t.db.select().from(clients)).filter((c) => !c.isPlaceholder)).toHaveLength(real);
    const [saved] = await t.db.select().from(siteLeads);
    expect(saved).toMatchObject({ orderId: result.draftId });
  });

  it("клієнт за телефоном: один збіг підставляється, кілька чи жодного дають «Новий клієнт»", async () => {
    const known = uniquePhone();
    await t.db
      .insert(clientContacts)
      .values({ clientId: t.client.id, name: "Олена", phone: known });
    const found = await receiveSiteLead(t.db, lead({ phone: known }), { now: NOW });
    if (!found.ok) throw new Error("очікувався успіх");
    expect(
      (await t.db.select().from(orders).where(eq(orders.id, found.draftId)))[0]!.clientId,
    ).toBe(t.client.id);
    expect(
      (await t.db.select().from(orders).where(eq(orders.id, found.draftId)))[0]!.draftPayload,
    ).toMatchObject({ isPlaceholder: false });

    const shared = uniquePhone();
    const [other] = await t.db.insert(clients).values({ code: "АА955", name: "Інший" }).returning();
    await t.db.insert(clientContacts).values([
      { clientId: t.client.id, name: "А", phone: shared },
      { clientId: other!.id, name: "Б", phone: shared },
    ]);
    const ambiguous = await receiveSiteLead(t.db, lead({ phone: shared }), { now: NOW });
    if (!ambiguous.ok) throw new Error("очікувався успіх");
    expect(
      (await t.db.select().from(orders).where(eq(orders.id, ambiguous.draftId)))[0]!.draftPayload,
    ).toMatchObject({ isPlaceholder: true });
  });

  it("львівський склад дає чернетку для Львова, доставка Нова Пошта з текстом", async () => {
    const lviv = await receiveSiteLead(
      t.db,
      lead({ phone: uniquePhone(), delivery: "Самовивіз зі складу у Львові" }),
      { now: NOW },
    );
    const np = await receiveSiteLead(
      t.db,
      lead({ phone: uniquePhone(), delivery: "Нова пошта, Одеса, відділення 4" }),
      { now: NOW },
    );
    if (!lviv.ok || !np.ok) throw new Error("очікувався успіх");
    const [a] = await t.db.select().from(orders).where(eq(orders.id, lviv.draftId));
    const [b] = await t.db.select().from(orders).where(eq(orders.id, np.draftId));
    expect(a!.locationId).not.toBe(b!.locationId);
    expect(b).toMatchObject({
      deliveryMethod: "np",
      deliveryText: "Нова пошта, Одеса, відділення 4",
    });
  });

  it("дубль: той самий телефон у межах 10 хвилин не створює другої чернетки, інший час створює", async () => {
    const phone = uniquePhone();
    const first = await receiveSiteLead(t.db, lead({ phone }), { now: NOW });
    const again = await receiveSiteLead(t.db, lead({ phone }), {
      now: new Date(NOW.getTime() + 60_000),
    });
    if (!first.ok || !again.ok) throw new Error("очікувався успіх");
    expect(again).toEqual({ ok: true, draftId: first.draftId, duplicate: true });
    expect(await t.db.select().from(siteLeads)).toHaveLength(1);
    const later = await receiveSiteLead(
      t.db,
      { ...lead({ phone }), receivedAt: new Date(NOW.getTime() + 15 * 60_000).toISOString() },
      { now: NOW },
    );
    expect(later).toMatchObject({ ok: true, duplicate: false });
    expect(await t.db.select().from(siteLeads)).toHaveLength(2);
  });

  it("та сама заявка по обидва боки десятихвилинної межі: один дубль, інша заявка нова (D452)", async () => {
    const phone = uniquePhone();
    const at = (time: string, extra: Parameters<typeof lead>[0] = {}) =>
      receiveSiteLead(
        t.db,
        { ...lead({ phone, ...extra }), receivedAt: `2026-12-29T${time}Z` },
        { now: NOW },
      );
    const first = await at("10:09:59");
    if (!first.ok) throw new Error("очікувався успіх");
    expect(await at("10:10:01")).toEqual({ ok: true, draftId: first.draftId, duplicate: true });
    expect(await t.db.select().from(siteLeads)).toHaveLength(1);
    // Через десять хвилин це вже нове замовлення, так само як і заявка з іншим вмістом.
    expect(await at("10:19:59")).toMatchObject({ ok: true, duplicate: false });
    expect(await at("10:20:01", { comment: "Інша заявка" })).toMatchObject({ duplicate: false });
  });

  it("не розпізнаний телефон і некоректне тіло повертають 422 і 400, заявка не зберігається", async () => {
    expect(await receiveSiteLead(t.db, lead({ phone: "abc" }), { now: NOW })).toMatchObject({
      ok: false,
      status: 422,
    });
    // Н11: відповіді українською, без англійських технічних текстів zod.
    expect(await receiveSiteLead(t.db, { lead: {} }, { now: NOW })).toMatchObject({
      ok: false,
      status: 400,
      error: "Вкажіть телефон.",
    });
    expect(await receiveSiteLead(t.db, "рядок", { now: NOW })).toMatchObject({
      ok: false,
      status: 400,
      error: "Некоректний запит.",
    });
    expect(
      await receiveSiteLead(t.db, lead({ phone: uniquePhone(), name: 5 as never }), { now: NOW }),
    ).toMatchObject({ ok: false, status: 400, error: "Некоректний запит: поле «lead.name»." });
    expect(await t.db.select().from(siteLeads)).toHaveLength(0);
  });

  it("кілька видів льоду й товар із довідника стають одним замовленням (D269)", async () => {
    await createProduct(t.db, t.users.owner, {
      name: "Набір для свята",
      unit: "шт",
      producedByWorkshop: true,
      deliveryMethods: ["pickup", "our_delivery", "np"],
    });
    const result = await receiveSiteLead(
      t.db,
      lead({
        phone: uniquePhone(),
        comment: undefined,
        items: [
          { title: "Сухий лід, 16 мм, 10 кг", quantity: 10, unit: "кг", price: 750 },
          { title: "Сухий лід, 3 мм, 5 кг", quantity: 5, unit: "кг", price: 375 },
          { title: "Набір для свята", quantity: 2, unit: "шт", price: 1800 },
          { title: "Апарат WC60 Pro", quantity: 1, unit: "шт", price: 5000 },
        ],
      }),
      { now: NOW },
    );
    if (!result.ok) throw new Error("очікувався успіх");
    const [order] = await t.db.select().from(orders).where(eq(orders.id, result.draftId));
    expect(order!.kgSold).toBe("15.000");
    const items = await t.db.select().from(orderItems).where(eq(orderItems.orderId, order!.id));
    const ice = items.filter((item) => item.kind === "ice").sort((a, b) => a.sort - b.sort);
    expect(ice.map((item) => [item.iceTypeId, item.qty])).toEqual([
      [t.ice16, "10.000"],
      [t.ice3, "5.000"],
    ]);
    // Лише товар із довідника; апарата в CRM немає, тому він тільки в коментарі.
    const others = items.filter((item) => item.kind === "other");
    expect(others.map((item) => [item.title, item.qty])).toEqual([["Набір для свята", "2.000"]]);
    expect(others[0]!.productId).not.toBeNull();
    expect(order!.comment).toContain("Позиції: Апарат WC60 Pro × 1 шт.");
    expect(order!.comment).not.toContain("5000");
    expect((order!.draftPayload as { unclear: string[] }).unclear.join(" ")).toContain(
      "такого немає в CRM: Апарат WC60 Pro × 1 шт",
    );
  });

  it("невідомий тип заявки й невідомі позиції не губляться; чернетка не втрачається", async () => {
    const result = await receiveSiteLead(
      t.db,
      lead({
        phone: uniquePhone(),
        type: "питання",
        items: [{ title: "Бокс 46 л", quantity: 2, unit: "шт" }],
        comment: undefined,
      }),
      { now: NOW },
    );
    if (!result.ok) throw new Error("очікувався успіх");
    const [order] = await t.db.select().from(orders).where(eq(orders.id, result.draftId));
    expect(order!.comment).toContain("Тип заявки: питання.");
    expect(order!.comment).toContain("Позиції: Бокс 46 л × 2 шт.");
    expect(order!.kgSold).toBe("0.000");
  });

  it("замовлення з кошика сайту: адреса без способу доставки не губиться, а цін у коментарі немає", async () => {
    const result = await receiveSiteLead(
      t.db,
      lead({
        phone: uniquePhone(),
        comment: undefined,
        messenger: "https://t.me/example",
        delivery: "Одеса, вул. Прикладна, 1",
        items: [{ title: "Сухий лід, 16 мм, 10 кг", quantity: 20, unit: "кг", price: 1600 }],
      }),
      { now: NOW },
    );
    if (!result.ok) throw new Error("очікувався успіх");
    const [order] = await t.db.select().from(orders).where(eq(orders.id, result.draftId));
    expect(order!.kgSold).toBe("20.000");
    expect(order!.comment).toContain("Отримання: Одеса, вул. Прикладна, 1.");
    // Повний текст повідомлення з Telegram не копіюємо: там суми, а коментар бачить цех.
    expect(order!.comment).not.toContain("Повідомлення:");
    expect(order!.comment).not.toContain("1600");
  });

  it("порожня заявка (лише телефон і текст) зберігає текст повідомлення", async () => {
    const result = await receiveSiteLead(
      t.db,
      lead({ phone: uniquePhone(), comment: undefined, items: [] }),
      { now: NOW },
    );
    if (!result.ok) throw new Error("очікувався успіх");
    const [order] = await t.db.select().from(orders).where(eq(orders.id, result.draftId));
    expect(order!.comment).toContain("Повідомлення: Нова заявка з сайту");
    // Самовивіз має свій спосіб доставки, тож окремого «Отримання» не треба.
    expect(order!.comment).not.toContain("Отримання:");
  });

  describe("бокси й сума з сайту (D268)", () => {
    const ice = { title: "Сухий лід, 16 мм, 10 кг", quantity: 10, unit: "кг", price: 800 };
    const rentBox = {
      title: "Термобокс 15 кг (оренда)",
      quantity: 1,
      unit: "шт",
      price: 500,
      box: { mode: "rent", sizeKg: 15, rent: 200, deposit: 300 },
    };

    const draftOf = async (overrides: Record<string, unknown>) => {
      const result = await receiveSiteLead(
        t.db,
        lead({ phone: uniquePhone(), comment: undefined, messenger: undefined, ...overrides }),
        { now: NOW },
      );
      if (!result.ok) throw new Error("очікувався успіх");
      const [order] = await t.db.select().from(orders).where(eq(orders.id, result.draftId));
      const tare = await t.db
        .select({ code: boxTypes.code, count: orderBoxes.count })
        .from(orderBoxes)
        .innerJoin(boxTypes, eq(boxTypes.id, orderBoxes.boxTypeId))
        .where(eq(orderBoxes.orderId, order!.id));
      const items = await t.db.select().from(orderItems).where(eq(orderItems.orderId, order!.id));
      const unclear = (order!.draftPayload as { unclear: string[] }).unclear;
      return { order: order!, tare, items, unclear };
    };

    it("оренда: наш бокс у тарі, оренда й застава в сумі (D365)", async () => {
      // Прайс у тестах 75 ₴/кг: 750 + 200 оренда + 300 застава.
      const { order, tare, items, unclear } = await draftOf({
        items: [ice, rentBox],
        total: 1250,
      });
      expect(tare).toEqual([{ code: "ours_small_19", count: 1 }]);
      expect(order.boxOwnership).toBe("ours");
      expect(items.find((item) => item.kind === "other" && !item.productId)).toMatchObject({
        title: "Оренда бокса Малий 19 л",
        price: "200.00",
        amount: "200.00",
      });
      // У прайсі CRM застави немає: береться застава із сайту.
      expect(items.find((item) => item.title.startsWith("Застава"))).toMatchObject({
        title: "Застава за бокс Малий 19 л",
        price: "300.00",
      });
      expect(order.total).toBe("1250.00");
      expect(order.internalComment).toContain("На сайті покупцю показано разом 1");
      // Коментар замовлення бачить цех: у ньому ні грошей, ні боксів, які вже є в тарі.
      expect(order.comment ?? "").not.toMatch(/₴|грн|Термобокс/);
      expect(unclear.join(" ")).not.toContain("Сума не збігається");
    });

    it("оренду можна виправити чи прибрати формою, а збереження без неї її не чіпає", async () => {
      const { order } = await draftOf({ items: [ice, rentBox] });
      const rentOf = async () => {
        const items = await t.db.select().from(orderItems).where(eq(orderItems.orderId, order.id));
        const [row] = await t.db.select().from(orders).where(eq(orders.id, order.id));
        return {
          rent: items.filter((item) => item.kind === "other" && !item.productId),
          total: row!.total,
        };
      };

      await updateOrder(t.db, t.users.owner, order.id, { comment: "Передзвонити" });
      await updateOrder(t.db, t.users.owner, order.id, { rentPrice: "200" });
      expect(await rentOf()).toMatchObject({
        rent: [{ title: "Оренда бокса Малий 19 л", amount: "200.00" }],
        total: "1250.00",
      });

      await updateOrder(t.db, t.users.owner, order.id, { rentPrice: "100" });
      expect(await rentOf()).toMatchObject({ rent: [{ amount: "100.00" }], total: "1150.00" });

      await updateOrder(t.db, t.users.owner, order.id, { rentPrice: null });
      // Застава 300 лишається: її прибирає окреме поле.
      expect(await rentOf()).toMatchObject({ rent: [], total: "1050.00" });
      await expect(updateOrder(t.db, t.users.owner, order.id, { rentPrice: "-5" })).rejects.toThrow(
        "не може бути від'ємною",
      );
    });

    it("два різні бокси: вкладка «Чернетки» називає обидва, а не множить перший", async () => {
      const { order } = await draftOf({
        items: [
          { ...ice, quantity: 40 },
          { ...rentBox, box: { mode: "rent", sizeKg: 30, rent: 200, deposit: 300 } },
          rentBox,
        ],
      });
      const drafts = await listIntakeDrafts(t.db, t.users.manager, { limit: 200 });
      expect(drafts.find((draft) => draft.orderId === order.id)?.boxText).toBe(
        "1 × Довгий 46 л, 1 × Малий 19 л",
      );
    });

    it("сума чернетки не та, що бачив покупець: попередження в «Неясно»", async () => {
      const { order, unclear } = await draftOf({ items: [ice, rentBox], total: "1300" });
      expect(order.total).toBe("1250.00");
      expect(unclear.join(" ")).toContain("Сума не збігається");
    });

    it("куплений бокс це продаж за прайсом CRM, свій бокс покупця йде в «Бокс клієнта»", async () => {
      const [long] = await t.db.select().from(boxTypes).where(eq(boxTypes.code, "ours_long_46"));
      await changeBoxPrice(t.db, t.users.owner, {
        boxTypeId: long!.id,
        pricePerUnit: 650,
        validFrom: "2026-01-01",
      });
      const bought = await draftOf({
        items: [
          ice,
          { title: "Термобокс", quantity: 2, unit: "шт", box: { mode: "buy", sizeKg: 30 } },
        ],
      });
      expect(bought.items.find((item) => item.kind === "box_sale")).toMatchObject({
        boxTypeId: long!.id,
        amount: "1300.00",
      });
      expect(bought.tare).toEqual([]);

      const own = await draftOf({
        items: [
          ice,
          {
            title: "Без бокса IceLab: клієнт надішле свій термобокс",
            quantity: 1,
            unit: "шт",
            box: { mode: "own" },
          },
        ],
      });
      expect(own.tare).toEqual([{ code: "client_box", count: 1 }]);
      expect(own.order.boxOwnership).toBe("client");
      expect(own.order.comment).toContain("клієнт надішле свій термобокс");
    });

    it("незрозумілий бокс не губиться й не відкидає заявку", async () => {
      const { order, tare } = await draftOf({
        items: [
          ice,
          { title: "Бокс 100 кг", quantity: 1, unit: "шт", box: { mode: "rent", sizeKg: 100 } },
          { title: "Дивний бокс", quantity: 1, unit: "шт", box: { mode: "позичити" } },
        ],
      });
      expect(tare).toEqual([]);
      expect(order.comment).toContain("Бокс 100 кг × 1 шт");
      expect(order.comment).toContain("Дивний бокс × 1 шт");
    });

    it("швидке замовлення: одна упаковка й прохання уточнити кількість", async () => {
      const { order, unclear } = await draftOf({
        items: [ice],
        quickOrder: true,
        delivery: undefined,
      });
      expect(order.kgSold).toBe("10.000");
      expect(unclear).toContain(QUICK_ORDER_NOTE);
    });
  });

  it("консультація: чернетки немає (D153)", () => {
    expect(isConsultation(lead({ phone: "0671112233", type: "Консультація" }))).toBe(true);
    expect(isConsultation(lead({ phone: "0671112233", type: "замовлення" }))).toBe(false);
    expect(isConsultation("рядок")).toBe(false);
  });

  it("склад із сайту обирає менеджер (D152): до цього підтвердити не можна, збереження форми знімає позначку", async () => {
    const known = uniquePhone();
    await t.db
      .insert(clientContacts)
      .values({ clientId: t.client.id, name: "Олена", phone: known });
    const result = await receiveSiteLead(t.db, lead({ phone: known }), { now: NOW });
    if (!result.ok) throw new Error("очікувався успіх");
    const load = async () =>
      (await t.db.select().from(orders).where(eq(orders.id, result.draftId)))[0]!;
    expect((await load()).draftPayload).toMatchObject({ locationPending: true, repeat: true });
    expect(((await load()).draftPayload as { unclear: string[] }).unclear).toEqual(
      expect.arrayContaining([LOCATION_PENDING_NOTE, REPEAT_CONTACT_NOTE]),
    );
    await expect(
      transitionOrder(t.db, t.users.manager, result.draftId, "confirmed"),
    ).rejects.toThrow("Оберіть склад");

    // Менеджер обирає склад і спосіб оплати (без нього не підтвердити, D258).
    await updateOrder(t.db, t.users.manager, result.draftId, {
      locationId: (await load()).locationId,
      paymentKind: "fop",
    });
    const after = (await load()).draftPayload as { locationPending: boolean; unclear: string[] };
    expect(after.locationPending).toBe(false);
    expect(after.unclear).not.toContain(LOCATION_PENDING_NOTE);
    await transitionOrder(t.db, t.users.manager, result.draftId, "confirmed");
    expect((await load()).status).toBe("confirmed");
  });

  it("повторне звернення (D154): нова людина без позначки, друга заявка з того ж телефону з позначкою, клієнта не створюємо", async () => {
    const phone = uniquePhone();
    const first = await receiveSiteLead(t.db, lead({ phone }), { now: NOW });
    const second = await receiveSiteLead(
      t.db,
      { ...lead({ phone }), receivedAt: "2034-08-12T09:00:00Z" },
      { now: new Date("2034-08-12T09:00:00Z") },
    );
    if (!first.ok || !second.ok) throw new Error("очікувався успіх");
    const payload = async (id: string) =>
      (await t.db.select().from(orders).where(eq(orders.id, id)))[0]!.draftPayload as {
        repeat: boolean;
        isPlaceholder: boolean;
      };
    expect(await payload(first.draftId)).toMatchObject({ repeat: false, isPlaceholder: true });
    expect(await payload(second.draftId)).toMatchObject({ repeat: true, isPlaceholder: true });
  });
});
