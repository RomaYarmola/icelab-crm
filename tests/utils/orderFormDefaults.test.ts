import { describe, expect, it } from "vitest";
import { buildCreateDefaults, buildEditDefaults } from "@/components/ordersPage/orderFormDefaults";
import type { OrderCardView } from "@/server/order-views";

describe("початкові значення форми замовлення", () => {
  it("нове замовлення: дата й локація зі сторінки, джерело й оплата підставлені, решта порожня", () => {
    expect(
      buildCreateDefaults({
        date: "2026-11-14",
        locationId: "loc-1",
        sourceId: "src-1",
        paymentKind: "fop",
      }),
    ).toEqual({
      locationId: "loc-1",
      orderDate: "2026-11-14",
      iceTypeId: "",
      kgSold: "",
      kgToProduce: "",
      extraIce: [],
      sourceId: "src-1",
      deliveryMethod: "pickup",
      npPayer: "Recipient",
      deliveryPrice: "",
      rentPrice: "",
      depositPrice: "",
      addressId: "",
      deliveryText: "",
      timeWindow: "",
      recipientName: "",
      recipientPhone: "",
      boxLines: [],
      boxSales: [],
      products: [],
      boxOwnership: "ours",
      paymentKind: "fop",
      comment: "",
      internalComment: "",
    });
  });

  const order = {
    locationId: "loc-1",
    orderDate: "2026-11-13",
    iceTypeId: "ice-16",
    kgSold: "30.000",
    kgToProduce: "33.000",
    iceLines: [
      {
        itemId: "i2",
        iceTypeId: "ice-16",
        kgSold: "30.000",
        kgToProduce: "33.000",
        price: "75.00",
      },
    ],
    sourceId: null,
    deliveryMethod: "np",
    addressId: "ad1",
    deliveryText: null,
    timeWindow: "10:00-14:00",
    recipientName: "Марія",
    recipientPhone: "+380501234567",
    boxTypeId: null,
    boxCount: 2,
    boxLines: [
      { name: "Міні 9 л", count: 2, boxTypeId: "box-9", clientOwnBoxId: null, isClient: false },
    ],
    items: [
      { id: "i1", kind: "box_sale", boxTypeId: "box-46", qty: "2.000", price: "650.00" },
      { id: "i2", kind: "ice", boxTypeId: null, qty: "30.000", price: "75.00" },
    ],
    boxOwnership: "ours",
    paymentKind: "fop",
    comment: "До 10:00",
    internalComment: "Постійний клієнт",
  } as unknown as OrderCardView;

  it("зміна: кілограми без нулів, телефон у зручному вигляді, порожнє як порожній рядок", () => {
    expect(buildEditDefaults(order)).toMatchObject({
      kgSold: "30",
      kgToProduce: "33",
      sourceId: "",
      deliveryText: "",
      boxLines: [{ key: 1, owner: "ours", boxTypeId: "box-9", clientOwnBoxId: "", count: "2" }],
      boxSales: [{ key: 1, boxTypeId: "box-46", qty: "2", price: "650" }],
      recipientPhone: "+38 050 123 45 67",
      paymentKind: "fop",
      internalComment: "Постійний клієнт",
    });
  });

  it("платна доставка: сума позицій «Доставка», без них порожньо (D235)", () => {
    expect(buildEditDefaults(order).deliveryPrice).toBe("");
    const withDelivery = {
      ...order,
      items: [...order.items, { id: "i3", kind: "delivery", qty: "1.000", amount: "300.00" }],
    } as unknown as OrderCardView;
    expect(buildEditDefaults(withDelivery).deliveryPrice).toBe("300");
  });

  it("оренда боксів: сума позицій «Інше» з тарою, товари без тари не рахуються (D268)", () => {
    expect(buildEditDefaults(order).rentPrice).toBe("");
    const withRent = {
      ...order,
      items: [
        ...order.items,
        { id: "i4", kind: "other", boxTypeId: "box-19", qty: "1.000", amount: "200.00" },
        { id: "i5", kind: "other", boxTypeId: "box-46", qty: "2.000", amount: "400.00" },
        { id: "i6", kind: "other", boxTypeId: null, productId: "p1", amount: "90.00", qty: "1" },
      ],
    } as unknown as OrderCardView;
    expect(buildEditDefaults(withRent).rentPrice).toBe("600");
  });

  it("кілька видів льоду: перший вид у полях, решта рядками (D269)", () => {
    const mixed = {
      ...order,
      iceLines: [
        { itemId: "i2", iceTypeId: "ice-16", kgSold: "30.000", kgToProduce: "33.000" },
        { itemId: "i7", iceTypeId: "ice-3", kgSold: "5.000", kgToProduce: "6.000" },
      ],
      kgSold: "35.000",
      kgToProduce: "39.000",
    } as unknown as OrderCardView;
    expect(buildEditDefaults(mixed)).toMatchObject({
      kgSold: "30",
      kgToProduce: "33",
      extraIce: [{ key: 1, iceTypeId: "ice-3", kgSold: "5", kgToProduce: "6", price: "" }],
    });
  });

  it("поля, яких роль не отримала (спосіб оплати, внутрішній коментар), стають порожніми значеннями", () => {
    const limited = {
      ...order,
      paymentKind: undefined,
      internalComment: undefined,
    } as unknown as OrderCardView;
    expect(buildEditDefaults(limited)).toMatchObject({
      paymentKind: "",
      internalComment: "",
    });
  });

  it("«Не вказано» у формі зміни стає порожнім: спосіб треба вибрати (№4, D258)", () => {
    const unknown = { ...order, paymentKind: "unknown" } as unknown as OrderCardView;
    expect(buildEditDefaults(unknown).paymentKind).toBe("");
  });
});
