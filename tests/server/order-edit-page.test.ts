import { eq } from "drizzle-orm";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import EditOrderPage from "@/app/(app)/orders/[id]/edit/page";
import type { OrderFormOptions } from "@/components/ordersPage/orderFormTypes";
import { getDb } from "@/db/client";
import { boxTypes, clientOwnBoxes } from "@/db/schema";
import { requireUser } from "@/server/auth";
import { ForbiddenError } from "@/server/guards";
import { getOrderFormPrices } from "@/server/order-form";
import { transitionOrder } from "@/server/order-status";
import type { EditProduceContext } from "@/server/orders";
import type { UserRole } from "@/server/permissions";
import { changeBoxPrice, changeProductPrice } from "@/server/product-prices";
import { makeClient } from "../db/helpers";
import { type OrderTestContext, setupOrderTests } from "./order-helpers";

vi.mock("@/server/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/db/client", () => ({ getDb: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

/**
 * Форма зміни замовлення очима ролей (повторна перевірка 05.12.2026, П10, П11, П13, П14). Вона відкрита й
 * старшому локації: ні в її даних, ні на екрані цін і сум бути не може (D44). Ціни навмисно помітні,
 * щоб їх можна було шукати в усьому, що отримує браузер.
 */
const BOX_PRICE = "6173.00";
const PRODUCT_PRICE = "9137.00";
// Ідентифікатори (UUID) випадкові й подекуди містять «6173» чи «9137» серед шістнадцяткових цифр, тож
// число шукаємо окремо від них: без сусідніх цифр a-f і дефіса (так у CI тест упав 15.12.2026).
const SECRETS = /(?<![0-9a-f-])(?:6173|9137)(?![0-9a-f-])/i;

describe("форма зміни замовлення: ціни (D44), адреси й «виготовити»", () => {
  let t: OrderTestContext;
  let boxTypeId: string;
  let orderId: string;

  beforeAll(async () => {
    t = await setupOrderTests();
    boxTypeId = (await t.db.select().from(boxTypes).where(eq(boxTypes.code, "ours_long_46")))[0]!
      .id;
    await changeBoxPrice(t.db, t.users.owner, {
      boxTypeId,
      pricePerUnit: BOX_PRICE,
      validFrom: "2026-01-01",
    });
    await changeProductPrice(t.db, t.users.owner, {
      productCode: "nitrogen",
      pricePerUnit: PRODUCT_PRICE,
      validFrom: "2026-01-01",
    });
    const order = await t.create({
      deliveryMethod: "our_delivery",
      deliveryPrice: "100",
      boxSales: [{ boxTypeId, qty: 1 }],
      products: [{ code: "nitrogen", qty: "2", price: null }],
    });
    orderId = order.id;
    await transitionOrder(t.db, t.users.manager, orderId, "confirmed");
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });
  beforeEach(() => {
    vi.mocked(getDb).mockReturnValue(t.db as unknown as ReturnType<typeof getDb>);
  });

  /** Сторінка зміни очима ролі: її пропси (вони йдуть у браузер) і готова розмітка. */
  async function openEdit(role: UserRole, id = orderId) {
    vi.mocked(requireUser).mockResolvedValue(t.users[role]);
    const element = (await EditOrderPage({
      params: Promise.resolve({ id }),
    })) as ReactElement<{
      options: OrderFormOptions;
      canSeeMoney: boolean;
      produce: EditProduceContext;
    }>;
    return { props: element.props, html: renderToStaticMarkup(element) };
  }

  it("старший локації: у даних сторінки немає жодної ціни, товари лишаються за назвами", async () => {
    const { props, html } = await openEdit("location_lead");
    expect(props.options.boxPrices).toEqual({});
    expect(props.options.products?.map((product) => [product.code, product.price])).toContainEqual([
      "nitrogen",
      null,
    ]);
    expect(JSON.stringify(props)).not.toMatch(SECRETS);
    expect(html).not.toMatch(SECRETS);
  });

  it("старший локації: на екрані немає полів цін, платної доставки й суми", async () => {
    const { props, html } = await openEdit("location_lead");
    expect(props.canSeeMoney).toBe(false);
    for (const text of ["Сума замовлення", "Ціна", "Платна доставка", "₴", "прайс"]) {
      expect(html, text).not.toContain(text);
    }
    // Те, що йому дозволено змінювати (D58), і склад замовлення лишаються.
    expect(html).toMatch(/Виготовити<span class="sr-only">, (<!-- -->)?кг/);
    expect(html).toContain("Коментар для виробництва");
    expect(html).toContain("Рідкий азот");
    expect(html).toContain("Бокс на продаж 1");
  });

  it("доки адреси клієнта не прийшли, форма не каже, що їх немає", async () => {
    for (const role of ["location_lead", "manager"] as const) {
      const { html } = await openEdit(role);
      expect(html, role).not.toContain("немає збережених адрес");
    }
  });

  it("доки бокси клієнта не прийшли, форма не каже, що їх немає", async () => {
    const own = await makeClient(t.db, { name: "Клієнт зі своїм боксом" });
    const [grey] = await t.db
      .insert(clientOwnBoxes)
      .values({ clientId: own.id, name: "Сірий", capacityKg: "20" })
      .returning();
    const order = await t.create({
      clientId: own.id,
      boxes: [{ clientOwnBoxId: grey!.id, count: 1 }],
    });
    await transitionOrder(t.db, t.users.manager, order.id, "confirmed");
    for (const role of ["location_lead", "manager"] as const) {
      const { html } = await openEdit(role, order.id);
      expect(html, role).toContain("Бокс клієнта");
      expect(html, role).not.toContain("ще немає боксів");
      expect(html, role).not.toContain("Додайте їх у картці клієнта");
      expect(html, role).toContain("Завантажуємо бокси клієнта");
    }
  });

  it("«виготовити» показує записане в замовленні число, а не продане (П14)", async () => {
    const manual = await t.create({ kgToProduce: 37 });
    const plus = await makeClient(t.db, {
      name: "Надбавка у формі",
      markupPercentOverride: "10.00",
    });
    const suggested = await t.create({ clientId: plus.id });
    for (const [id, expected, isSuggested] of [
      [manual.id, "37", false],
      [suggested.id, "33", true],
    ] as const) {
      await transitionOrder(t.db, t.users.manager, id, "confirmed");
      for (const role of ["location_lead", "manager"] as const) {
        const { props, html } = await openEdit(role, id);
        expect(props.produce, role).toEqual({
          suggested: isSuggested,
          markupPercent: isSuggested ? 10 : 0,
          fractionalKg: false,
        });
        expect(
          /Виготовити<span class="sr-only">[\s\S]*?<input[^>]*?value="([^"]*)"/.exec(html)?.[1],
          role,
        ).toBe(expected);
      }
    }
  });

  it("власник і менеджер, як і раніше, бачать ціни й суму", async () => {
    for (const role of ["owner", "manager"] as const) {
      const { props, html } = await openEdit(role);
      expect(props.canSeeMoney, role).toBe(true);
      expect(props.options.boxPrices?.[boxTypeId], role).toBe(BOX_PRICE);
      expect(html, role).toContain("Сума замовлення");
      expect(html, role).toContain("Ціна, ₴/кг");
      expect(html, role).toMatch(/Ціна за штуку<span class="sr-only">, (<!-- -->)?₴/);
      expect(html, role).toMatch(/Платна доставка<span class="sr-only">, (<!-- -->)?₴/);
    }
  });

  it("ціни для форми: за правом на прайс, ролям без замовлень відмова", async () => {
    for (const role of ["owner", "manager"] as const) {
      const prices = await getOrderFormPrices(t.db, t.users[role]);
      expect(prices.boxPrices[boxTypeId], role).toBe(BOX_PRICE);
      expect(prices.products.find((product) => product.code === "nitrogen")?.price, role).toBe(
        PRODUCT_PRICE,
      );
    }
    expect(JSON.stringify(await getOrderFormPrices(t.db, t.users.location_lead))).not.toMatch(
      SECRETS,
    );
    for (const role of ["accountant", "production", "driver"] as const) {
      await expect(getOrderFormPrices(t.db, t.users[role]), role).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    }
  });
});
