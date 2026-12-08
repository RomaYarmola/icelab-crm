import { and, asc, eq } from "drizzle-orm";
import { boxTypes } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { formatMoney } from "@/utils/formatNumber";

/**
 * Бокси й гроші замовлення з сайту (D268). Сайт знає лише місткість бокса («15 кг», «30 кг»), тому
 * тип тари це найменший наш бокс, куди стільки вміщається. Оренда стає тарою (наш бокс, його треба
 * повернути) й окремим рядком у сумі, а застава в суму не входить. Куплений бокс це продаж боксу за
 * прайсом CRM (D161: ціну боксів беремо з довідника). Свій бокс покупця йде в тару «Бокс клієнта».
 */

export type SiteBoxItem = {
  title?: string;
  quantity?: number | string;
  unit?: string;
  box?: {
    mode: "rent" | "buy" | "own";
    sizeKg?: number | string;
    rent?: number | string;
    deposit?: number | string;
  };
};

export type SiteBoxType = {
  id: string;
  code: string;
  name: string;
  capacityKg: string | null;
  isClientOwned: boolean;
};

export type SiteBoxPlan = {
  /** Тара замовлення: наші бокси в оренду й бокси покупця. */
  tare: { boxTypeId: string; count: number }[];
  /** Бокси на продаж, як у розборі заявки (код типу). */
  sales: { type_code: string; count: number }[];
  /** Рядки «Оренда бокса» в суму замовлення. */
  rentItems: {
    kind: "other";
    title: string;
    qty: number;
    unit: string;
    price: number;
    boxTypeId: string;
  }[];
  /** Застава разом, грн. */
  deposit: number;
  /** Пояснення в коментар (його бачить цех, тому без сум). */
  notes: string[];
  /** Рядки, які не вдалося розпізнати: підуть у коментар як звичайні позиції. */
  unmapped: SiteBoxItem[];
};

const MAX_BOXES = 10_000;
const MAX_MONEY = 100_000;

const money = (value: number | string | undefined): number => {
  const parsed = Number(String(value ?? "").replace(",", "."));
  return Number.isFinite(parsed) && parsed > 0 && parsed <= MAX_MONEY ? parsed : 0;
};

/** Активна тара для льоду: з неї добираємо тип за місткістю. */
export function loadSiteBoxTypes(db: AnyPgDatabase): Promise<SiteBoxType[]> {
  return db
    .select({
      id: boxTypes.id,
      code: boxTypes.code,
      name: boxTypes.name,
      capacityKg: boxTypes.capacityKg,
      isClientOwned: boxTypes.isClientOwned,
    })
    .from(boxTypes)
    .where(and(eq(boxTypes.isActive, true), eq(boxTypes.kind, "ice")))
    .orderBy(asc(boxTypes.sort));
}

/** Розкладає рядки боксів із заявки сайту на тару, продаж, оренду й заставу. Без бази. */
export function planSiteBoxes(items: SiteBoxItem[], types: SiteBoxType[]): SiteBoxPlan {
  const plan: SiteBoxPlan = {
    tare: [],
    sales: [],
    rentItems: [],
    deposit: 0,
    notes: [],
    unmapped: [],
  };
  const ours = types
    .filter((type) => !type.isClientOwned && type.capacityKg !== null)
    .sort((a, b) => Number(a.capacityKg) - Number(b.capacityKg));
  const clientType = types.find((type) => type.isClientOwned);

  for (const item of items) {
    const count = Number(item.quantity);
    const box = item.box;
    if (!box || !Number.isInteger(count) || count < 1 || count > MAX_BOXES) {
      plan.unmapped.push(item);
      continue;
    }
    if (box.mode === "own") {
      if (!clientType) {
        plan.unmapped.push(item);
        continue;
      }
      plan.tare.push({ boxTypeId: clientType.id, count });
      if (item.title?.trim()) plan.notes.push(`${item.title.trim()}.`);
      continue;
    }
    const size = Number(box.sizeKg);
    const type = size > 0 ? ours.find((candidate) => Number(candidate.capacityKg) >= size) : null;
    if (!type) {
      plan.unmapped.push(item);
      continue;
    }
    if (box.mode === "buy") {
      plan.sales.push({ type_code: type.code, count });
      continue;
    }
    plan.tare.push({ boxTypeId: type.id, count });
    const rent = money(box.rent);
    if (rent > 0) {
      plan.rentItems.push({
        kind: "other",
        title: `Оренда бокса ${type.name}`,
        qty: count,
        unit: "шт",
        price: rent,
        boxTypeId: type.id,
      });
    }
    plan.deposit += money(box.deposit) * count;
  }
  return plan;
}

/** Внутрішній коментар (бачать лише власник і менеджер): що покупцю пообіцяв сайт. */
export function siteMoneyNote(siteTotal: number | null, deposit: number): string | null {
  const parts = [
    siteTotal ? `На сайті покупцю показано разом ${formatMoney(siteTotal)}.` : null,
    deposit > 0
      ? `Застава за бокс ${formatMoney(deposit)} у суму замовлення не входить: повернути, коли бокс повернуть.`
      : null,
  ].filter(Boolean);
  return parts.join(" ") || null;
}

/** Рядок у «Неясно», коли сума чернетки не та, що бачив покупець (застава не рахується). */
export function siteTotalWarning(
  siteTotal: number | null,
  deposit: number,
  draftTotal: number,
): string | null {
  if (!siteTotal) return null;
  const expected = siteTotal - deposit;
  if (Math.abs(expected - draftTotal) < 0.01) return null;
  return `Сума не збігається з сайтом: покупець бачив ${formatMoney(expected)} без застави, у чернетці ${formatMoney(draftTotal)}. Перевірте ціни.`;
}
