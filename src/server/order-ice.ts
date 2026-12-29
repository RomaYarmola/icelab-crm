import { and, asc, eq, inArray } from "drizzle-orm";
import { iceTypes, orderItems, orders } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { computeLinesProduce, parseDecimal } from "@/utils/orderMath";
import { ValidationError } from "./errors";
import { parsePricePerKg } from "./price-rules";
import { resolvePrice } from "./prices";

/**
 * Позиції «Лід» замовлення (D269, замінює «рівно одна» з D55). Видів льоду може бути кілька, кожен
 * зі своїми кілограмами, «виготовити» й ціною. Колонки `orders` лишаються підсумком: вид першого
 * рядка і кілограми разом, тому водій, відправка, фінанси та звіти по кілограмах рахують як раніше.
 * Коли вид один, діють саме колонки `orders` (так лежать усі замовлення, створені раніше).
 */

type OrderRow = typeof orders.$inferSelect;

export type IceOrder = Pick<
  OrderRow,
  "id" | "iceTypeId" | "kgSold" | "kgToProduce" | "priceManual"
>;

export type IceLine = {
  /** Позиція замовлення цього рядка; `null`, якщо її ще не записано. */
  itemId: string | null;
  iceTypeId: string | null;
  iceTypeName: string | null;
  kgSold: string;
  kgToProduce: string;
  price: string;
  priceManual: boolean;
};

/** Скільки видів льоду вміщає одне замовлення. */
export const MAX_ICE_LINES = 6;

/** Рядки льоду кількох замовлень: у кожного щонайменше один. */
export async function loadIceLines(
  db: AnyPgDatabase,
  list: IceOrder[],
): Promise<Map<string, IceLine[]>> {
  const result = new Map<string, IceLine[]>();
  if (list.length === 0) return result;
  const items = await db
    .select()
    .from(orderItems)
    .where(
      and(
        inArray(
          orderItems.orderId,
          list.map((order) => order.id),
        ),
        eq(orderItems.kind, "ice"),
      ),
    )
    .orderBy(asc(orderItems.sort), asc(orderItems.createdAt), asc(orderItems.id));
  const types = await db.select({ id: iceTypes.id, name: iceTypes.name }).from(iceTypes);
  const nameOf = (id: string | null) => types.find((type) => type.id === id)?.name ?? null;

  const byOrder = new Map<string, typeof items>();
  for (const item of items) byOrder.set(item.orderId, [...(byOrder.get(item.orderId) ?? []), item]);

  for (const order of list) {
    const own = byOrder.get(order.id) ?? [];
    if (own.length <= 1) {
      result.set(order.id, [
        {
          itemId: own[0]?.id ?? null,
          iceTypeId: order.iceTypeId,
          iceTypeName: nameOf(order.iceTypeId),
          kgSold: order.kgSold,
          kgToProduce: order.kgToProduce,
          price: own[0]?.price ?? "0.00",
          priceManual: order.priceManual,
        },
      ]);
      continue;
    }
    result.set(
      order.id,
      own.map((item) => ({
        itemId: item.id,
        iceTypeId: item.iceTypeId,
        iceTypeName: nameOf(item.iceTypeId),
        kgSold: item.qty,
        kgToProduce: item.kgToProduce ?? "0.000",
        price: item.price,
        priceManual: item.priceManual ?? false,
      })),
    );
  }
  return result;
}

/** Рядки льоду одного замовлення. */
export async function loadOrderIceLines(db: AnyPgDatabase, order: IceOrder): Promise<IceLine[]> {
  return (await loadIceLines(db, [order])).get(order.id)!;
}

/** Підсумок для колонок `orders`: вид першого рядка й кілограми разом. */
export function iceSummary(lines: Pick<IceLine, "iceTypeId" | "kgSold" | "kgToProduce">[]) {
  const sum = (values: string[]) =>
    (
      values.reduce((total, value) => total + Math.round(parseDecimal(value) * 1000), 0) / 1000
    ).toFixed(3);
  return {
    iceTypeId: lines[0]?.iceTypeId ?? null,
    kgSold: sum(lines.map((line) => line.kgSold)),
    kgToProduce: sum(lines.map((line) => line.kgToProduce)),
  };
}

export const iceItemTitle = (iceTypeName: string | null): string =>
  iceTypeName ? `Лід ${iceTypeName}` : "Лід";

/**
 * Перевіряє набір видів льоду, коли їх більше одного: у кожного рядка є вид і кілограми, а однаковий
 * вид не повторюється. `keep`: види, що вже стоять у замовленні (прихований тип у них дозволено).
 */
export async function assertIceLines(
  db: AnyPgDatabase,
  lines: { iceTypeId: string | null; kgSold: string }[],
  keep: (string | null)[] = [],
): Promise<void> {
  if (lines.length < 2) return;
  if (lines.length > MAX_ICE_LINES) throw new ValidationError("Забагато видів льоду.");
  const types = await db
    .select({ id: iceTypes.id, name: iceTypes.name, isActive: iceTypes.isActive })
    .from(iceTypes);
  const seen = new Set<string>();
  for (const [index, line] of lines.entries()) {
    const place = index === 0 ? "першого" : `${index + 1}-го`;
    if (!line.iceTypeId) {
      throw new ValidationError(`Оберіть вид льоду для ${place} рядка.`);
    }
    const type = types.find((candidate) => candidate.id === line.iceTypeId);
    if (!type) throw new ValidationError("Тип льоду не знайдено.");
    if (!type.isActive && !keep.includes(type.id)) {
      throw new ValidationError("Цей тип льоду приховано: оберіть інший.");
    }
    if (seen.has(type.id)) {
      throw new ValidationError(`Лід ${type.name} вказано двічі: складіть кілограми в один рядок.`);
    }
    seen.add(type.id);
    if (!(parseDecimal(line.kgSold) > 0)) {
      throw new ValidationError(`Вкажіть кілограми для льоду ${type.name}.`);
    }
  }
}

/** Підказка «виготовити» для кожного рядка (D53, D165). */
export const suggestProduce = (
  lines: { kgSold: string }[],
  percent: number,
  maxKg: number | null,
): number[] =>
  computeLinesProduce(
    lines.map((line) => parseDecimal(line.kgSold)),
    percent,
    maxKg,
  );

/** Чи записане «виготовити» кожного рядка досі є підказкою (D53): таке перераховується. */
export function suggestedFlags(
  lines: Pick<IceLine, "kgSold" | "kgToProduce">[],
  percent: number,
  maxKg: number | null,
): boolean[] {
  const suggestion = suggestProduce(lines, percent, maxKg);
  return lines.map((line, index) => parseDecimal(line.kgToProduce) === suggestion[index]);
}

/** Рядок льоду, яким його надіслали: порожні поля означають «лишити чи порахувати». */
export type IceLineChange = {
  iceTypeId: string | null;
  kgSold: string;
  kgToProduce?: string;
  /** Число: ціна вручну. `null`: порахувати за прайсом. Немає поля: лишити як є. */
  price?: string | number | null;
};

/** Рядок без льоду: виду чи кілограмів немає, ціни теж. */
const isEmptyIce = (line: IceLine) =>
  line.iceTypeId === null || (parseDecimal(line.kgSold) === 0 && !(parseDecimal(line.price) > 0));

/**
 * Нові рядки льоду замовлення з кількома видами (D269) за тими самими правилами, що й для одного:
 * ціна чернетки без ручної береться з прайсу (D52), після підтвердження ціни не рухаються, а
 * доданий вид одразу отримує ціну з прайсу; «виготовити» перераховується лише там, де воно було
 * підказкою (D53).
 */
export async function planIceLines(
  db: AnyPgDatabase,
  input: {
    status: string;
    current: IceLine[];
    main: IceLineChange;
    /** `null`: інші види не чіпали. */
    extra: IceLineChange[] | null;
    produceByType: { iceTypeId: string; kgToProduce: string }[];
    clientId: string;
    /** Локація замовлення: від неї залежить індивідуальна ціна клієнта (D308). */
    locationId: string;
    orderDate: string;
    /** Змінили види, дату, клієнта чи локацію: неручні ціни чернетки беремо з прайсу заново. */
    reprice: boolean;
    percent: { before: number; after: number };
    maxKg: { before: number | null; after: number | null };
    /** Змінили клієнта, спосіб отримання чи тару. */
    inputsChanged: boolean;
  },
): Promise<{ lines: IceLine[]; recalculated: boolean }> {
  const { current } = input;
  const wanted: IceLineChange[] = [
    input.main,
    ...(input.extra ??
      current.slice(1).map((line) => ({ iceTypeId: line.iceTypeId, kgSold: line.kgSold }))),
  ];
  await assertIceLines(
    db,
    wanted,
    current.map((line) => line.iceTypeId),
  );
  const types = await db.select({ id: iceTypes.id, name: iceTypes.name }).from(iceTypes);

  // Старий рядок того самого виду; першому, якщо вид змінили, лишається перший старий.
  const used = new Set<IceLine>();
  const olds = wanted.map((line) => {
    const old = current.find((c) => c.iceTypeId === line.iceTypeId && !used.has(c));
    if (old) used.add(old);
    return old;
  });
  if (!olds[0] && current[0] && !used.has(current[0])) olds[0] = current[0];

  const linesChanged =
    wanted.length !== current.length ||
    wanted.some(
      (line, index) =>
        line.iceTypeId !== current[index]!.iceTypeId ||
        parseDecimal(line.kgSold) !== parseDecimal(current[index]!.kgSold),
    );
  const changed = linesChanged || input.inputsChanged;
  const wasSuggested = suggestedFlags(current, input.percent.before, input.maxKg.before);
  const suggestion = suggestProduce(wanted, input.percent.after, input.maxKg.after);
  const isDraft = input.status === "draft";

  let recalculated = false;
  const lines: IceLine[] = [];
  for (const [index, line] of wanted.entries()) {
    const old = olds[index];
    const name = types.find((type) => type.id === line.iceTypeId)?.name ?? null;

    let kgToProduce =
      input.produceByType.find((entry) => entry.iceTypeId === line.iceTypeId)?.kgToProduce ??
      line.kgToProduce;
    if (kgToProduce === undefined) {
      if (old && !(changed && wasSuggested[current.indexOf(old)])) kgToProduce = old.kgToProduce;
      else {
        kgToProduce = suggestion[index]!.toFixed(3);
        recalculated = true;
      }
    }

    let price = old?.price;
    let priceManual = old?.priceManual ?? false;
    if (line.price !== undefined && line.price !== null) {
      price = parsePricePerKg(line.price);
      priceManual = true;
    } else {
      if (line.price === null) priceManual = false;
      const typeChanged = !old || old.iceTypeId !== line.iceTypeId;
      const fromList =
        !priceManual &&
        line.iceTypeId !== null &&
        // Підтверджене замовлення без льоду (лише бокси чи товар) має порожній перший рядок: лід у
        // ньому новий, тож ціна теж із прайсу.
        (isDraft ? typeChanged || input.reprice || line.price === null : !old || isEmptyIce(old));
      if (fromList) {
        const resolved = await resolvePrice(db, {
          clientId: input.clientId,
          iceTypeId: line.iceTypeId!,
          locationId: input.locationId,
          date: input.orderDate,
        });
        if (!isDraft && !(resolved && parseDecimal(resolved.pricePerKg) > 0)) {
          throw new ValidationError(
            `Немає ціни для льоду ${name}: внесіть її в прайс чи в картку клієнта.`,
          );
        }
        price = resolved?.pricePerKg ?? "0.00";
      }
    }

    lines.push({
      itemId: old?.itemId ?? null,
      iceTypeId: line.iceTypeId,
      iceTypeName: name,
      kgSold: line.kgSold,
      kgToProduce,
      price: price ?? "0.00",
      priceManual,
    });
  }
  return { lines, recalculated };
}

/**
 * Записує рядки льоду замість наявних. Позицію того самого виду оновлюємо на місці (так журнал змін
 * показує зміну, а не видалення), зайві видаляємо. Коли вид лишається один, поля рядка порожні:
 * діють колонки `orders`.
 */
export async function saveIceLines(
  tx: AnyPgDatabase,
  orderId: string,
  lines: IceLine[],
  productId: string | null,
): Promise<void> {
  const existing = await tx
    .select({ id: orderItems.id, iceTypeId: orderItems.iceTypeId })
    .from(orderItems)
    .where(and(eq(orderItems.orderId, orderId), eq(orderItems.kind, "ice")))
    .orderBy(asc(orderItems.sort), asc(orderItems.createdAt), asc(orderItems.id));
  const free = new Set(existing.map((item) => item.id));
  const take = (id: string | null) => (id && free.delete(id) ? id : null);
  // Спершу ті, що знають свою позицію; решта забирають вільні по порядку.
  const targets = lines.map((line) => take(line.itemId));
  for (const [index, target] of targets.entries()) {
    if (target) continue;
    const next = existing.find((item) => free.has(item.id));
    targets[index] = next ? take(next.id) : null;
  }
  if (free.size > 0) await tx.delete(orderItems).where(inArray(orderItems.id, [...free]));

  const multi = lines.length > 1;
  for (const [index, line] of lines.entries()) {
    const values = {
      title: iceItemTitle(line.iceTypeName),
      qty: line.kgSold,
      price: line.price,
      iceTypeId: multi ? line.iceTypeId : null,
      kgToProduce: multi ? line.kgToProduce : null,
      priceManual: multi ? line.priceManual : null,
      sort: index,
    };
    const id = targets[index];
    if (id) {
      await tx.update(orderItems).set(values).where(eq(orderItems.id, id));
    } else {
      await tx.insert(orderItems).values({
        ...values,
        orderId,
        kind: "ice",
        unit: "кг",
        productId,
      });
    }
  }
}
