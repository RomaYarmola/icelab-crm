import { and, asc, eq, inArray } from "drizzle-orm";
import { boxTypes, orderItems, type orders, products } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { parseDecimal } from "@/utils/orderMath";
import { ValidationError } from "./errors";
import { DEPOSIT_PRODUCT_CODE, planBoxDeposit } from "./order-box-deposit";
import { planBoxRent, type RentBoxLine, RENT_TITLE } from "./order-box-rent";
import type { CreateOrderInput } from "./orders";

/**
 * Оренда й застава наявного замовлення як вхід для нового розрахунку: для графіка (D292) і для
 * чернетки, в якій змінили клієнта. Самі суми не копіюємо, бо в іншого клієнта чи на іншу дату вони
 * свої; лишаємо тільки ті, що вписали вручну.
 */

export type RentTerms = {
  rentBoxes: RentBoxLine[];
  /** Сума, вписана вручну; без неї рахуємо за клієнтом і прайсом. */
  rentPrice?: string;
  depositPrice?: string;
};

type ItemRow = typeof orderItems.$inferSelect;
type BoxCount = { boxTypeId: string | null; count: number };

const sumOf = (items: { qty: string | number; price: string }[]): string =>
  items
    .reduce((sum, row) => sum + parseDecimal(String(row.qty)) * parseDecimal(row.price), 0)
    .toFixed(2);

/**
 * Які бокси в оренді. Рядок за видом має кількість; рядок на всю суму, вписану вручну, має кількість
 * 1, тоді беремо її з тари замовлення.
 */
function rentedBoxesOf(items: ItemRow[], boxLines: BoxCount[]): RentBoxLine[] {
  const result = new Map<string, number>();
  for (const item of items) {
    if (!item.boxTypeId) continue;
    const inOrder = boxLines
      .filter((line) => line.boxTypeId === item.boxTypeId)
      .reduce((sum, line) => sum + line.count, 0);
    const qty = parseDecimal(item.qty);
    const count = qty > 1 ? qty : inOrder || 1;
    result.set(item.boxTypeId, Math.max(result.get(item.boxTypeId) ?? 0, count));
  }
  return [...result].map(([boxTypeId, count]) => ({ boxTypeId, count }));
}

/** Умови оренди замовлення; `null`, якщо оренди в ньому немає. */
export async function loadRentTerms(
  db: AnyPgDatabase,
  order: Pick<typeof orders.$inferSelect, "id" | "clientId" | "orderDate">,
  boxLines: BoxCount[],
): Promise<RentTerms | null> {
  const items = await db
    .select({ item: orderItems, code: products.code })
    .from(orderItems)
    .leftJoin(products, eq(products.id, orderItems.productId))
    .where(and(eq(orderItems.orderId, order.id), eq(orderItems.kind, "other")))
    .orderBy(asc(orderItems.createdAt));
  const rent = items.flatMap(({ item, code }) => (!code && item.boxTypeId ? [item] : []));
  if (rent.length === 0) return null;
  const deposit = items.flatMap(({ item, code }) => (code === DEPOSIT_PRODUCT_CODE ? [item] : []));

  const rentBoxes = rentedBoxesOf([...rent, ...deposit], boxLines);
  const input = { clientId: order.clientId, date: order.orderDate, boxes: rentBoxes };
  // Ціни в прайсі може не бути (замовлення із сайту): тоді записана сума і є домовленою.
  const usualRent = await planBoxRent(db, input).then(sumOf, (error: unknown) => {
    if (error instanceof ValidationError) return null;
    throw error;
  });
  const usualDeposit = sumOf(await planBoxDeposit(db, input));
  return {
    rentBoxes,
    ...(usualRent === sumOf(rent) ? {} : { rentPrice: sumOf(rent) }),
    ...(usualDeposit === sumOf(deposit) ? {} : { depositPrice: sumOf(deposit) }),
  };
}

/**
 * Графіки, створені до цього виправлення, тримають оренду звичайною позицією без виду бокса, а
 * заставу звичайним товаром. Повертаємо їм справжню оренду (сума та сама) і заставу за прайсом.
 */
export async function restoreRentTerms<T extends Omit<CreateOrderInput, "orderDate">>(
  db: AnyPgDatabase,
  template: T,
): Promise<T> {
  const goods = (template.products ?? []).filter((line) => line.code !== DEPOSIT_PRODUCT_CODE);
  const isRent = (title: string) => title === RENT_TITLE || title.startsWith(`${RENT_TITLE} `);
  const rent = (template.items ?? []).filter((item) => isRent(item.title));
  const cleaned: T = {
    ...template,
    ...(template.products ? { products: goods } : {}),
  };
  if (rent.length === 0 || template.rentBoxes) return cleaned;

  const inBoxes = (template.boxes ?? []).flatMap((line) =>
    line.boxTypeId ? [{ boxTypeId: line.boxTypeId, count: line.count }] : [],
  );
  const names = rent.map((item) => item.title.slice(RENT_TITLE.length + 1)).filter(Boolean);
  const types = names.length
    ? await db
        .select({ id: boxTypes.id, name: boxTypes.name })
        .from(boxTypes)
        .where(inArray(boxTypes.name, names))
    : [];
  const rentBoxes = rent.flatMap((item) => {
    const type = types.find((row) => `${RENT_TITLE} ${row.name}` === item.title);
    // Рядок на всю суму виду бокса не називає: це бокси з тари зразка.
    if (item.title === RENT_TITLE) return inBoxes.slice(0, 1);
    return type ? [{ boxTypeId: type.id, count: Number(item.qty ?? 1) }] : [];
  });
  // Вид перейменували чи прибрали: лишаємо позиції як були, щоб не загубити суму.
  if (rentBoxes.length !== rent.length) return cleaned;
  return {
    ...cleaned,
    items: (template.items ?? []).filter((item) => !isRent(item.title)),
    rentBoxes,
    rentPrice: sumOf(rent.map((item) => ({ qty: item.qty ?? 1, price: String(item.price ?? 0) }))),
  };
}
