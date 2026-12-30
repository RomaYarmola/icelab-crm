import { isValidElement, type ReactElement, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import type { CashOrderView } from "@/server/cash";
import CashEntryForm from "./CashEntryForm";
import CashOrderCard from "./CashOrderCard";
import type { CashActions } from "./cashTypes";

const ORDER = {
  id: "11111111-1111-4111-8111-111111111111",
  number: 5569,
  orderDate: "2026-12-30",
  deliveryMethod: "pickup",
  locationName: "Київ",
  clientName: "Тест",
  clientCode: "АА8",
  status: "shipped",
  amountDue: "1000.00",
  receivedSum: "0.00",
  remainingSum: "1000.00",
  isPaid: false,
  isPartial: false,
  paidManually: false,
  entries: [],
} as unknown as CashOrderView;

/** Форма готівки в дереві картки разом із її `key`. */
function findForm(node: ReactNode): ReactElement<{ remainingSum: string }> | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findForm(child);
      if (found) return found;
    }
    return null;
  }
  if (!isValidElement<Record<string, ReactNode>>(node)) return null;
  if (node.type === CashEntryForm) {
    return node as unknown as ReactElement<{ remainingSum: string }>;
  }
  return findForm(Object.values(node.props));
}

function renderForm(order: CashOrderView) {
  return findForm(
    CashOrderCard({
      order,
      canRecord: true,
      canReverse: true,
      showLocation: false,
      actions: {} as CashActions,
    }),
  );
}

describe("CashOrderCard", () => {
  // Інший `key` створює форму заново: вона губить відповідь сервера, вікно лишається відкритим із
  // рештою в полі, і повторний дотик записує гроші, яких не було (D461).
  it("після часткової оплати лишає ту саму форму, щоб вона закрила вікно", () => {
    const before = renderForm(ORDER);
    const after = renderForm({
      ...ORDER,
      receivedSum: "400.00",
      remainingSum: "600.00",
      isPartial: true,
    });

    expect(before).not.toBeNull();
    expect(after).not.toBeNull();
    expect(after!.key).toBe(before!.key);
    expect(after!.props.remainingSum).toBe("600.00");
  });
});
