import type { OrderTemplate } from "@/server/order-duplicates";
import type { OrderCardView } from "@/server/order-views";
import { parseDecimal, sumAmounts } from "@/utils/orderMath";
import { formatPhone } from "@/utils/phone";
import type { OrderFormOptions, OrderFormValues } from "./orderFormTypes";

/**
 * Початкові значення форми нового замовлення (ТЗ 6.3, D260): дата (за замовчуванням завтра),
 * локація, останнє джерело цього менеджера, спосіб оплати з типу клієнта; решта порожня.
 */
export function buildCreateDefaults(input: {
  date: string;
  locationId: string;
  sourceId?: string | null;
  paymentKind?: string;
}): OrderFormValues {
  return {
    locationId: input.locationId,
    orderDate: input.date,
    iceTypeId: "",
    kgSold: "",
    kgToProduce: "",
    extraIce: [],
    sourceId: input.sourceId ?? "",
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
    paymentKind: input.paymentKind ?? "",
    comment: "",
    internalComment: "",
  };
}

/** Сума позицій «Доставка» (порожньо, якщо їх немає чи роль не бачить грошей). */
function deliveryPriceOf(order: OrderCardView): string {
  const amounts = order.items.flatMap((item) =>
    item.kind === "delivery" && item.amount !== undefined ? [item.amount] : [],
  );
  return amounts.length > 0 ? String(parseDecimal(sumAmounts(amounts))) : "";
}

/** Сума оренди боксів: позиції «Інше» з типом тари й без товару (D268). */
function rentPriceOf(order: OrderCardView): string {
  const amounts = order.items.flatMap((item) =>
    item.kind === "other" && item.boxTypeId && !item.productId && item.amount !== undefined
      ? [item.amount]
      : [],
  );
  return amounts.length > 0 ? String(parseDecimal(sumAmounts(amounts))) : "";
}

/** Початкові значення форми зміни з картки замовлення (поля, яких роль не отримала, порожні). */
export function buildEditDefaults(
  order: OrderCardView,
  /** Товари без типів: щоб упізнати їхні позиції в замовленні. */
  productOptions: { id: string; code: string }[] = [],
): OrderFormValues {
  const kg = (value: string) => String(parseDecimal(value));
  // Перший вид льоду живе в полях замовлення, решта окремими рядками (D269).
  const [mainIce, ...moreIce] = order.iceLines;
  const boxItems = order.items.filter((item) => item.kind === "other" && item.boxTypeId);
  // У старих замовленнях оренда з ручною сумою одним рядком (до D444): решту видів каже застава.
  const rentedTypes = new Set(
    boxItems.some((item) => !item.productId) ? boxItems.map((item) => item.boxTypeId!) : [],
  );
  return {
    locationId: order.locationId,
    orderDate: order.orderDate,
    iceTypeId: order.iceTypeId ?? "",
    kgSold: kg(mainIce?.kgSold ?? order.kgSold),
    kgToProduce: kg(mainIce?.kgToProduce ?? order.kgToProduce),
    extraIce: moreIce.map((line, index) => ({
      key: index + 1,
      iceTypeId: line.iceTypeId ?? "",
      kgSold: kg(line.kgSold),
      kgToProduce: kg(line.kgToProduce),
      produceTouched: false,
      price: "",
    })),
    sourceId: order.sourceId ?? "",
    deliveryMethod: order.deliveryMethod,
    npPayer: order.npPayer,
    deliveryPrice: deliveryPriceOf(order),
    rentPrice: rentPriceOf(order),
    depositPrice: order.deposit ? String(parseDecimal(order.deposit.amount)) : "",
    addressId: order.addressId ?? "",
    deliveryText: order.deliveryText ?? "",
    timeWindow: order.timeWindow ?? "",
    recipientName: order.recipientName ?? "",
    recipientPhone: order.recipientPhone ? formatPhone(order.recipientPhone) : "",
    products: order.items.flatMap((item, index) => {
      const product = productOptions.find((candidate) => candidate.id === item.productId);
      return product
        ? [
            {
              key: index + 1,
              code: product.code,
              qty: String(parseDecimal(item.qty)),
              price: item.price ? String(parseDecimal(item.price)) : "",
            },
          ]
        : [];
    }),
    boxSales: order.items
      .filter((item) => item.kind === "box_sale" && item.boxTypeId)
      .map((item, index) => ({
        key: index + 1,
        boxTypeId: item.boxTypeId ?? "",
        qty: String(parseDecimal(item.qty)),
        price: item.price ? String(parseDecimal(item.price)) : "",
      })),
    boxLines:
      order.boxLines.length === 0 && order.boxCount > 0
        ? [
            {
              key: 1,
              owner: order.boxOwnership === "client" ? ("client" as const) : ("ours" as const),
              boxTypeId: "",
              clientOwnBoxId: "",
              count: String(order.boxCount),
              untyped: true as const,
            },
          ]
        : order.boxLines.map((line, index) => ({
            key: index + 1,
            owner: line.isClient ? ("client" as const) : ("ours" as const),
            boxTypeId: line.boxTypeId ?? "",
            clientOwnBoxId: line.clientOwnBoxId ?? "",
            count: String(line.count),
            // Позиція оренди з цим видом бокса означає, що наш бокс у тарі в оренді (D363).
            rented: !line.isClient && line.boxTypeId !== null && rentedTypes.has(line.boxTypeId),
          })),
    boxOwnership: order.boxOwnership,
    // «Не вказано» у формі не вибирають (D258): поле порожнє, доки спосіб не оберуть.
    paymentKind: !order.paymentKind || order.paymentKind === "unknown" ? "" : order.paymentKind,
    comment: order.comment ?? "",
    internalComment: order.internalComment ?? "",
  };
}

/**
 * «Як минулого разу» (D57, D422): поля форми з шаблону. Дата й ціни лишаються новими; товар чи бокс,
 * якого вже немає в списках, не переносимо, а називаємо в `notCopied`.
 */
export function valuesFromTemplate(
  current: OrderFormValues,
  source: OrderTemplate,
  options: Pick<OrderFormOptions, "products" | "boxTypes">,
): { values: OrderFormValues; notCopied: string[] } {
  const amount = (value: string) => String(parseDecimal(value));
  const isSold = (line: OrderTemplate["products"][number]) =>
    options.products?.some((product) => product.code === line.code) === true;
  const hasBox = (line: OrderTemplate["boxSales"][number]) =>
    options.boxTypes.some((type) => type.id === line.boxTypeId);
  return {
    values: {
      ...current,
      locationId: source.locationId,
      iceTypeId: source.iceTypeId ?? "",
      kgSold: amount(source.kgSold),
      extraIce: source.extraIce.map((line, index) => ({
        key: index + 1,
        iceTypeId: line.iceTypeId,
        kgSold: amount(line.kgSold),
        kgToProduce: "",
        produceTouched: false,
        price: "",
      })),
      sourceId: source.sourceId ?? "",
      deliveryMethod: source.deliveryMethod,
      npPayer: source.npPayer,
      deliveryPrice: source.deliveryPrice ? amount(source.deliveryPrice) : "",
      addressId: source.addressId ?? "",
      deliveryText: source.deliveryText ?? "",
      timeWindow: source.timeWindow ?? "",
      recipientName: source.recipientName ?? "",
      recipientPhone: source.recipientPhone ?? "",
      boxLines: source.boxLines.map((line, index) => ({
        key: index + 1,
        owner: line.clientOwnBoxId ? ("client" as const) : ("ours" as const),
        boxTypeId: line.boxTypeId ?? "",
        clientOwnBoxId: line.clientOwnBoxId ?? "",
        count: String(line.count),
        rented:
          !line.clientOwnBoxId &&
          line.boxTypeId !== null &&
          source.rentedBoxTypeIds.includes(line.boxTypeId),
      })),
      boxSales: source.boxSales.filter(hasBox).map((line, index) => ({
        key: index + 1,
        boxTypeId: line.boxTypeId,
        qty: amount(line.qty),
        price: "",
      })),
      products: source.products.filter(isSold).map((line, index) => ({
        key: index + 1,
        code: line.code,
        qty: amount(line.qty),
        price: "",
      })),
      boxOwnership: source.boxOwnership,
      // «Не вказано» не переносимо: спосіб треба вибрати (D258).
      paymentKind: source.paymentKind === "unknown" ? current.paymentKind : source.paymentKind,
    },
    notCopied: [
      ...source.products.filter((line) => !isSold(line)).map((line) => line.title),
      ...source.boxSales.filter((line) => !hasBox(line)).map((line) => line.title),
      ...source.otherItems,
    ],
  };
}
