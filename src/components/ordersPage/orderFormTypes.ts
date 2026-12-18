import type { ClientListItem } from "@/server/client-views";
import type { DuplicateOrder, OrderTemplate } from "@/server/order-duplicates";
import type {
  ClientAddressOption,
  ClientContactOption,
  ClientRentOption,
  ClientOwnBoxOption,
  OrderPricing,
} from "@/server/order-form";
import type { OrderProductOption } from "@/server/order-products";
import type { FormAction } from "../clientsPage/clientActions";

/** Клієнт, вибраний у формі замовлення. */
export type PickedClient = {
  id: string;
  code: string;
  name: string;
  /** Тип клієнта: з нього підставляється спосіб оплати (D258). */
  legalType?: "person" | "fop" | "company" | null;
  /** Звичайний спосіб оплати з картки: підставляється першим, перед типом (D302). */
  usualPaymentKind?: "cash" | "fop" | "company" | "unknown" | null;
};

/** Рядок тари у формі: вид бокса (наш тип або бокс клієнта) і кількість рядком. */
export interface BoxLineDraft {
  key: number;
  /** Чий бокс у цьому рядку: наш чи клієнта (20.11.2026: питаємо для кожного рядка). */
  owner: "ours" | "client";
  boxTypeId: string;
  clientOwnBoxId: string;
  count: string;
  /** Наш бокс іде в оренду за одну відправку (D363): до суми додається оренда. */
  rented?: boolean;
  /** Кількість із заявки, де вид бокса не названо: показуємо її, щоб збереження не стерло. */
  untyped?: true;
}

/** Ще один вид льоду в замовленні, крім першого (D269). */
export interface IceLineDraft {
  key: number;
  iceTypeId: string;
  kgSold: string;
  kgToProduce: string;
  /** «Виготовити» виправили вручну: тоді його надсилаємо, інакше рахує сервер. */
  produceTouched: boolean;
  price: string;
}

/** Рядок «товар без типу» (рідкий азот): код, кількість і ціна за одиницю (порожня: за прайсом). */
export interface ProductLineDraft {
  key: number;
  code: string;
  qty: string;
  price: string;
}

/** Рядок «бокс на продаж»: вид, кількість і ціна за штуку (порожня означає «за прайсом»). */
export interface BoxSaleDraft {
  key: number;
  boxTypeId: string;
  qty: string;
  price: string;
}

/** Усі поля форми замовлення рядками: так вони живуть у полях введення. */
export interface OrderFormValues {
  locationId: string;
  orderDate: string;
  iceTypeId: string;
  kgSold: string;
  kgToProduce: string;
  /** Інші види льоду, крім першого (D269). */
  extraIce: IceLineDraft[];
  sourceId: string;
  deliveryMethod: string;
  /** Хто платить Новій Пошті за доставку (D356): `Recipient` чи `Sender`. */
  npPayer: string;
  /** Платна доставка, грн (D235); порожньо: безкоштовна чи входить у ціну. */
  deliveryPrice: string;
  /** Оренда боксів, грн (D268): є лише там, де її принесла заявка з сайту. */
  rentPrice: string;
  /** Застава за орендовані бокси, грн (D365): порожньо — за прайсом, 0 — без застави. */
  depositPrice: string;
  addressId: string;
  deliveryText: string;
  timeWindow: string;
  recipientName: string;
  recipientPhone: string;
  /** Тара рядками: що й скільки (20.11.2026). */
  boxLines: BoxLineDraft[];
  /** Бокси на продаж (D174). */
  boxSales: BoxSaleDraft[];
  /** Товари без типів (рідкий азот та інші, D174, D176). */
  products: ProductLineDraft[];
  boxOwnership: string;
  paymentKind: string;
  comment: string;
  internalComment: string;
}

/** Довідники для списків вибору у формі замовлення. */
export interface OrderFormOptions {
  locations: { id: string; name: string }[];
  iceTypes: { id: string; name: string }[];
  sources: { id: string; name: string }[];
  /** `capacityKg`: скільки кг вміщає бокс (для підказки «виготовити», D165). */
  boxTypes: {
    id: string;
    name: string;
    capacityKg?: string | null;
    isClientOwned?: boolean;
    /** `dewar` сосуд Дюара: не продається й не вміщає лід. */
    kind?: string;
  }[];
  /** Чинні ціни прайсу боксів: тип → ціна за штуку (D175). */
  boxPrices?: Record<string, string>;
  /** Прайс оренди боксів (D363): вид бокса → ціна за відправку. */
  boxRentPrices?: Record<string, string>;
  /** Прайс застави: вид бокса → застава за бокс (D365). */
  boxDepositPrices?: Record<string, string>;
  /** Товари без типів для вибору в замовленні (рідкий азот та майбутні). */
  products?: OrderProductOption[];
}

/** Серверні дії і підказки форми. У каталозі `/ui-kit` це заглушки. */
export interface OrderFormActions {
  submit: FormAction;
  searchClients: (query: string) => Promise<ClientListItem[]>;
  clientAddresses: (clientId: string) => Promise<ClientAddressOption[]>;
  /** Основний контакт клієнта: отримувач разової адреси власної доставки за замовчуванням. */
  clientContact: (clientId: string) => Promise<ClientContactOption | null>;
  /** Своя ціна оренди бокса клієнта (D363); `null` — за прайсом. */
  clientRentPrice: (clientId: string) => Promise<ClientRentOption | null>;
  /** Бокси клієнта для вибору, коли тара клієнтська (D164). */
  clientOwnBoxes: (clientId: string) => Promise<ClientOwnBoxOption[]>;
  pricing: (input: {
    clientId: string;
    iceTypeId?: string | null;
    locationId: string;
    orderDate: string;
    deliveryMethod?: string | null;
  }) => Promise<OrderPricing | null>;
  findDuplicates: (input: {
    clientId: string;
    orderDate: string;
    iceTypeId?: string | null;
    excludeId?: string;
  }) => Promise<DuplicateOrder[]>;
  repeatLast: (clientId: string) => Promise<OrderTemplate | null>;
}
