import type { FixedChange } from "@/server/finance/expenses";
import { formatPrice } from "@/utils/formatNumber";

export const uah = (value: string) => `${formatPrice(value)} ₴`;

/** «Київ: 500 ₴ → 600 ₴», для першої суми без «було». */
export function changeTitle(change: FixedChange) {
  const amount =
    change.previous === null
      ? uah(change.amount)
      : `${uah(change.previous)} → ${uah(change.amount)}`;
  return `${change.place}: ${amount}`;
}
