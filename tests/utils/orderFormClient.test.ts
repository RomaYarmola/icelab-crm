import { describe, expect, it } from "vitest";
import {
  addressesFor,
  fieldsForClient,
  produceAfterEdit,
  selectedAddressId,
  withAddressText,
  withPickedAddress,
} from "@/components/ordersPage/orderFormClient";
import { buildCreateDefaults } from "@/components/ordersPage/orderFormDefaults";

const addresses = [
  { id: "own", kind: "delivery" },
  { id: "post", kind: "np_warehouse" },
  { id: "courier", kind: "np_address" },
];
const ids = (list: { id: string }[]) => list.map((a) => a.id);
const choose = (method: string, picked: string, saved = "") => {
  const shown = addressesFor(addresses, method, saved);
  return { shown: ids(shown), selected: selectedAddressId(addresses, shown, picked) };
};

describe("форма замовлення: адреси за способом отримання", () => {
  it("вибрану адресу своєї доставки при переході на Нову Пошту знято", () => {
    expect(choose("np", "own")).toEqual({ shown: ["post", "courier"], selected: "" });
  });

  it("адреса Нової Пошти не годиться для своєї доставки, а самовивіз бере будь-яку", () => {
    expect(choose("our_delivery", "post")).toEqual({ shown: ["own"], selected: "" });
    expect(choose("pickup", "post")).toEqual({
      shown: ["own", "post", "courier"],
      selected: "post",
    });
  });

  it("видалену з картки адресу видно лише там, де вона вже записана (D457)", () => {
    const list = [...addresses, { id: "gone", kind: "np_warehouse", isRemoved: true }];
    expect(ids(addressesFor(list, "np", ""))).toEqual(["post", "courier"]);
    expect(ids(addressesFor(list, "np", "gone"))).toEqual(["post", "courier", "gone"]);
  });

  it("записана в замовленні адреса лишається, доки спосіб і клієнт ті самі", () => {
    expect(choose("np", "own", "own")).toEqual({
      shown: ["own", "post", "courier"],
      selected: "own",
    });
  });

  it("доки список адрес не прийшов, вибране не чіпаємо", () => {
    expect(selectedAddressId([], [], "own")).toBe("own");
  });
});

describe("форма замовлення: поля клієнта після його зміни", () => {
  const empty = buildCreateDefaults({
    date: "2026-12-04",
    locationId: "loc",
    sourceId: "src",
    paymentKind: "fop",
  });
  const ours = { key: 1, owner: "ours" as const, boxTypeId: "t", clientOwnBoxId: "", count: "2" };
  const theirs = {
    key: 2,
    owner: "client" as const,
    boxTypeId: "",
    clientOwnBoxId: "b",
    count: "1",
  };
  const saved = { ...empty, addressId: "post", boxLines: [ours, theirs] };

  it("інший клієнт: адреса й власні бокси попереднього прибрані, наші лишаються", () => {
    const next = fieldsForClient(saved, null);
    expect(next.addressId).toBe("");
    expect(next.boxLines).toEqual([ours]);
  });

  it("повернулись до клієнта замовлення: адреса й його бокси повернуті, зміни наших лишаються", () => {
    const changed = { ...fieldsForClient(saved, null), boxLines: [{ ...ours, count: "5" }] };
    const back = fieldsForClient(changed, saved);
    expect(back.addressId).toBe("post");
    expect(back.boxLines).toEqual([{ ...ours, count: "5" }, theirs]);
  });
});

describe("форма зміни: коли рахується нове «виготовити» (П14)", () => {
  const line = (key: number, boxTypeId: string, count: string) => ({
    key,
    owner: "ours" as const,
    boxTypeId,
    clientOwnBoxId: "",
    count,
  });
  const saved = {
    ...buildCreateDefaults({ date: "2026-12-05", locationId: "l1" }),
    kgSold: "30",
    kgToProduce: "33",
    boxLines: [line(1, "a", "1"), line(2, "b", "2")],
  };
  const after = (
    patch: Partial<typeof saved>,
    extra: { suggested?: boolean; client?: string } = {},
  ) =>
    produceAfterEdit({
      suggested: extra.suggested ?? true,
      savedClientId: "c1",
      saved,
      clientId: extra.client ?? "c1",
      values: { ...saved, ...patch },
    });

  it("без змін того, від чого воно залежить, лишається записане", () => {
    expect(after({})).toBe("unchanged");
    expect(after({ comment: "інше", orderDate: "2026-12-09" })).toBe("unchanged");
    expect(after({ kgSold: "30,0" })).toBe("unchanged");
    expect(after({ boxLines: [line(2, "b", "2"), line(1, "a", "1"), line(3, "", "")] })).toBe(
      "unchanged",
    );
    for (const kgSold of ["", "  ", "3о"]) expect(after({ kgSold }), kgSold).toBe("unchanged");
    expect(after({}, { client: "" })).toBe("unchanged");
  });

  it("зміна кг, тари, доставки чи клієнта дає нову підказку", () => {
    expect(after({ kgSold: "40" })).toBe("recalculated");
    expect(after({ boxLines: [line(1, "a", "2"), line(2, "b", "2")] })).toBe("recalculated");
    expect(after({ deliveryMethod: "np" })).toBe("recalculated");
    expect(after({}, { client: "c2" })).toBe("recalculated");
  });

  it("виправлене вручну не перераховується", () => {
    expect(after({ kgSold: "40" }, { suggested: false })).toBe("kept");
  });
});

describe("форма замовлення: разова адреса власної доставки (D306)", () => {
  const base = buildCreateDefaults({ date: "2026-12-16", locationId: "l1" });
  const own = { ...base, deliveryMethod: "our_delivery" as const };

  it("вписали текст: вибір адреси зі списку знято", () => {
    const next = withAddressText({ ...own, addressId: "own" }, "Київ, вул. Разова, 7");
    expect(next).toMatchObject({ addressId: "", deliveryText: "Київ, вул. Разова, 7" });
  });

  it("лише пробіли або стертий текст вибір адреси не чіпають", () => {
    expect(withAddressText({ ...own, addressId: "own" }, "  ").addressId).toBe("own");
    expect(withAddressText({ ...own, addressId: "own", deliveryText: "а" }, "").addressId).toBe(
      "own",
    );
  });

  it("вибрали адресу зі списку: текст зникає; «Не вибрано» текст лишає", () => {
    expect(
      withPickedAddress({ ...own, deliveryText: "Київ, вул. Разова, 7" }, "own"),
    ).toMatchObject({
      addressId: "own",
      deliveryText: "",
    });
    expect(
      withPickedAddress({ ...own, deliveryText: "Київ, вул. Разова, 7" }, "").deliveryText,
    ).toBe("Київ, вул. Разова, 7");
  });

  it("автобус, «Інший» і Нова Пошта: адреса й текст незалежні, як було", () => {
    for (const deliveryMethod of ["bus", "other", "np"] as const) {
      const values = { ...base, deliveryMethod, addressId: "a", deliveryText: "текст" };
      expect(withAddressText(values, "новий")).toMatchObject({
        addressId: "a",
        deliveryText: "новий",
      });
      expect(withPickedAddress(values, "b")).toMatchObject({
        addressId: "b",
        deliveryText: "текст",
      });
    }
  });
});
