import { describe, expect, it } from "vitest";
import {
  addressesFor,
  fieldsForClient,
  selectedAddressId,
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
