import { describe, expect, it } from "vitest";
import type { ClientDebt } from "@/server/payment-views";
import {
  countDebtFilters,
  filterDebts,
  readDebtFilters,
  splitCompanyDebts,
} from "@/utils/debtFilters";

const order = (
  id: string,
  number: number,
  remaining: string,
  extra: Partial<ClientDebt["orders"][number]> = {},
): ClientDebt["orders"][number] => ({
  id,
  number,
  orderDate: "2026-12-10",
  remaining,
  days: 3,
  deliveryMethod: "np",
  paymentKind: "company",
  ...extra,
});

const debts: ClientDebt[] = [
  {
    clientId: "c1",
    clientName: "ТОВ Уорлд Кур'єр",
    clientCode: "АА12",
    total: "26550.00",
    orders: [
      order("o1", 100006, "20000.10"),
      order("o2", 100013, "6549.90", { paymentKind: "cash", deliveryMethod: "pickup" }),
    ],
  },
  {
    clientId: "c2",
    clientName: "ТОВ МЛ Діла",
    clientCode: "ВС16",
    total: "10000.00",
    orders: [order("o3", 100023, "10000.00", { paymentKind: "fop" })],
  },
];

const filters = (values: Record<string, string>) => readDebtFilters(new URLSearchParams(values));

describe("фільтри вкладки «Борги»", () => {
  it("без фільтрів усі боржники як є", () => {
    expect(filterDebts(debts, filters({}))).toEqual(debts);
    expect(countDebtFilters(filters({ q: "діла" }))).toBe(0);
  });

  it("один клієнт: лише його борги", () => {
    const result = filterDebts(debts, filters({ debtClient: "c2" }));
    expect(result.map((debt) => debt.clientId)).toEqual(["c2"]);
    expect(countDebtFilters(filters({ debtClient: "c2" }))).toBe(1);
  });

  it("пошук за назвою, кодом без регістру чи номером замовлення", () => {
    expect(filterDebts(debts, filters({ q: "діла" })).map((d) => d.clientId)).toEqual(["c2"]);
    expect(filterDebts(debts, filters({ q: "аа12" })).map((d) => d.clientId)).toEqual(["c1"]);
    const byNumber = filterDebts(debts, filters({ q: "100013" }));
    expect(byNumber).toHaveLength(1);
    expect(byNumber[0]!.orders.map((o) => o.id)).toEqual(["o2"]);
    expect(byNumber[0]!.total).toBe("6549.90");
  });

  it("спосіб оплати залишає відповідні замовлення й перераховує борг", () => {
    const result = filterDebts(debts, filters({ debtPay: "company" }));
    expect(result.map((debt) => debt.clientId)).toEqual(["c1"]);
    expect(result[0]!.total).toBe("20000.10");
  });

  it("доставка разом з оплатою, без збігів порожньо", () => {
    expect(filterDebts(debts, filters({ debtDelivery: "pickup", debtPay: "fop" }))).toEqual([]);
  });
});

describe("борги ТОВ окремо (D375)", () => {
  it("ділить за способом оплати замовлення, суми рахує з частин", () => {
    const { company, other } = splitCompanyDebts(debts);
    expect(company.map((debt) => [debt.clientId, debt.total])).toEqual([["c1", "20000.10"]]);
    // Клієнт з обома видами оплати є в обох списках; найбільший борг першим.
    expect(other.map((debt) => [debt.clientId, debt.total])).toEqual([
      ["c2", "10000.00"],
      ["c1", "6549.90"],
    ]);
  });
});
