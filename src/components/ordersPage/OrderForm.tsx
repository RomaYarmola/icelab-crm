"use client";

import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import {
  canChargeDelivery,
  DELIVERY_METHOD_LABELS,
  SELECTABLE_DELIVERY_METHODS,
  PAYMENT_KIND_LABELS,
  paymentKindForClient,
  SELECTABLE_PAYMENT_KINDS,
} from "@/constants/orders";
import type { DuplicateOrder, OrderTemplate } from "@/server/order-duplicates";
import type {
  ClientAddressOption,
  ClientContactOption,
  ClientRentOption,
  ClientOwnBoxOption,
  OrderPricing,
} from "@/server/order-form";
import type { EditPolicy } from "@/server/order-rules";
import type { EditProduceContext } from "@/server/orders";
import { INLINE_HINTS } from "@/constants/hints";
import { NP_PAYER_LABELS } from "@/constants/np";
import { ORDER_STATUS_LABELS } from "@/constants/orders";
import { INITIAL_FORM_STATE } from "@/utils/formState";
import { formatPhone } from "@/utils/phone";
import { formatMoney, formatNumber, formatPricePerKg } from "@/utils/formatNumber";
import { isIsoDate } from "@/utils/isoDate";
import { computeLinesProduce, lineAmount, parseDecimal, sumAmounts } from "@/utils/orderMath";
import MainButton from "../shared/buttons/MainButton";
import Card from "../shared/cards/Card";
import Checkbox from "../shared/customizedInput/Checkbox";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import PhoneField from "../shared/customizedInput/PhoneField";
import CustomizedSelect from "../shared/customizedSelect/CustomizedSelect";
import Form from "../shared/form/Form";
import FormMessage from "../shared/form/FormMessage";
import MainLink from "../shared/links/MainLink";
import Text from "../shared/texts/Text";
import SectionTitle from "../shared/titles/SectionTitle";
import ClientPicker from "./ClientPicker";
import {
  addressesFor,
  fieldsForClient,
  produceAfterEdit,
  selectedAddressId,
  withAddressText,
  withPickedAddress,
} from "./orderFormClient";
import OrderBoxesField from "./OrderBoxesField";
import OrderBoxSalesField from "./OrderBoxSalesField";
import OrderIceLinesField from "./OrderIceLinesField";
import OrderProductsField from "./OrderProductsField";
import OrderTimeWindowField from "./OrderTimeWindowField";
import type {
  OrderFormActions,
  OrderFormOptions,
  OrderFormValues,
  PickedClient,
} from "./orderFormTypes";
import ChoiceGroup from "../shared/customizedInput/ChoiceGroup";

/** Нове замовлення: усе дозволено. */
const CREATE_POLICY: EditPolicy = {
  core: "free",
  price: "free",
  produce: true,
  comment: true,
  internalComment: true,
};

interface OrderFormProps {
  /** `create`: нове замовлення (клієнт, підказки, позиції), `edit`: зміна наявного за правилами D58. */
  mode: "create" | "edit";
  orderId?: string;
  options: OrderFormOptions;
  defaults: OrderFormValues;
  /** Клієнт, вибраний наперед (`?client=` чи клієнт замовлення при зміні). */
  initialClient: PickedClient | null;
  /** Для чернетки з «Новим клієнтом»: куди йти, щоб створити клієнта з даних заявки (D294). */
  newClientHref?: string;
  /** Що дозволено змінювати цій ролі в цьому статусі (для `edit`). */
  policy?: EditPolicy;
  /** Для чернетки бота: відділення Нової Пошти, знайдене за заявкою (D403). */
  draftWarehouse?: { warehouseRef: string; text: string } | null;
  /** Для `edit`: поточна ціна за кг (рядок бази) для підказки; без неї підказки про ціну немає. */
  currentPrice?: string | null;
  /** Для `edit`: записані ціни інших видів льоду (id виду → ціна), D269. */
  currentIcePrices?: Record<string, string>;
  /** Для `edit`: чи записане «виготовити» є підказкою й яка надбавка в клієнта зараз. */
  produce?: EditProduceContext;
  /** Для `create`: найраніша дозволена дата (ТЗ 6.3: учора для власника, сьогодні для менеджера). */
  minDate?: string;
  /** Внутрішній коментар бачать і міняють лише власник і менеджер. */
  canSeeInternal: boolean;
  /** Без права на гроші (старший локації, D44) форма не показує ні полів цін, ні суми. */
  canSeeMoney: boolean;
  actions: OrderFormActions;
  submitLabel: string;
}

const priceSourceLabel = (source: OrderPricing["source"]) =>
  source === "client"
    ? "ціна клієнта"
    : source === "client_any_type"
      ? "ціна клієнта для будь-якого типу"
      : source === "default"
        ? "за прайсом"
        : "";

/**
 * Форма замовлення: створення і зміна. Система підставляє ціну (за прайсом, видно звідки) і
 * «виготовити» з надбавкою, менеджер лише перевіряє. «Як минулого разу» копіює останнє замовлення
 * клієнта, а «Схожі замовлення» попереджає про дубль (збереження не блокується). У зміні поля,
 * закриті правилами D58, вимкнені, а там, де потрібна причина (запаковане), є поле причини.
 */
/** Хто платить Новій Пошті (D356): одержувач першим, бо так зазвичай. */
const NP_PAYER_OPTIONS = [
  { value: "Recipient", label: NP_PAYER_LABELS.Recipient },
  { value: "Sender", label: NP_PAYER_LABELS.Sender },
  { value: "ThirdPerson", label: NP_PAYER_LABELS.ThirdPerson },
];

/** Наші бокси «в оренду» з рядків тари: вид і кількість, по рядку на вид (D363). */
function rentLinesOf(lines: OrderFormValues["boxLines"]): { boxTypeId: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const line of lines) {
    const count = parseInt(line.count, 10);
    if (line.owner !== "ours" || !line.rented || !line.boxTypeId || !(count > 0)) continue;
    counts.set(line.boxTypeId, (counts.get(line.boxTypeId) ?? 0) + count);
  }
  return [...counts].map(([boxTypeId, count]) => ({ boxTypeId, count }));
}

export default function OrderForm({
  mode,
  orderId,
  options,
  defaults,
  initialClient,
  newClientHref,
  draftWarehouse,
  policy = CREATE_POLICY,
  currentPrice,
  currentIcePrices,
  produce,
  minDate,
  canSeeInternal,
  canSeeMoney,
  actions,
  submitLabel,
}: OrderFormProps) {
  const isCreate = mode === "create";
  const [state, formAction, isPending] = useActionState(actions.submit, INITIAL_FORM_STATE);

  const [values, setValues] = useState<OrderFormValues>(defaults);
  const [client, setClient] = useState<PickedClient | null>(initialClient);
  /** Чиї адреса й власні бокси зараз у полях: «Змінити» без нового вибору їх не чіпає. */
  const [fieldsClientId, setFieldsClientId] = useState(initialClient?.id ?? "");
  const [price, setPrice] = useState("");
  const [toProduceTouched, setToProduceTouched] = useState(false);
  const [note, setNote] = useState("");
  const [templateApplied, setTemplateApplied] = useState(false);
  /** Адресу змінили вручну: тоді підстановка за замовчуванням її не перебиває. */
  const [addressTouched, setAddressTouched] = useState(false);
  /** Спосіб оплати вибрали вручну: підстановка з картки клієнта його не перетирає (D258, D302). */
  const [paymentTouched, setPaymentTouched] = useState(false);
  /** Нова Пошта без адреси: позначка «потребує уточнення» (D260). */
  const [npAddressPending, setNpAddressPending] = useState(false);

  const set = <K extends keyof OrderFormValues>(name: K, value: OrderFormValues[K]) =>
    setValues((current) => ({ ...current, [name]: value }));

  // Клієнта обирають при створенні й у чернетці (№2: чернетка з «Новий клієнт» із заявки).
  const canPickClient = isCreate || (policy.core === "free" && policy.price === "free");
  const clientChanged = !isCreate && client?.id !== initialClient?.id;
  function pickClient(next: PickedClient | null) {
    setClient(next);
    if (next && !paymentTouched) {
      const fromClient = paymentKindForClient(next);
      // Нове замовлення: з типу клієнта (для фізособи порожньо). Зміна: лише якщо ще не вибрано.
      setValues((current) =>
        isCreate || current.paymentKind === "" ? { ...current, paymentKind: fromClient } : current,
      );
    }
    if (isCreate || !next || next.id === fieldsClientId) return;
    setFieldsClientId(next.id);
    setAddressTouched(false);
    setValues((current) =>
      fieldsForClient(current, next.id === initialClient?.id ? defaults : null),
    );
  }

  // --- Підказки з сервера: ціна й надбавка, адреси клієнта, схожі замовлення, «як минулого разу».
  // Кожна відповідь прив'язана до ключа запиту: відповідь на застарілі дані не показуємо.
  const hasValidDate = isIsoDate(values.orderDate);
  const clientId = client?.id ?? "";

  // Лід додають у замовлення, де його ціни ще немає (лише бокси чи товар): сервер візьме її з прайсу
  // (D412), тож показуємо її в сумі ще до збереження.
  const addsFirstIce =
    !isCreate && canSeeMoney && values.iceTypeId !== "" && !(parseDecimal(currentPrice ?? "0") > 0);
  const needsPricing = isCreate || clientChanged || addsFirstIce;
  const pricingKey = JSON.stringify([
    clientId,
    values.iceTypeId,
    values.locationId,
    values.orderDate,
    values.deliveryMethod,
  ]);
  const [pricingResult, setPricingResult] = useState<{
    key: string;
    data: OrderPricing | null;
  } | null>(null);
  useEffect(() => {
    if (!needsPricing || !clientId || !hasValidDate || !values.locationId) return;
    let isCurrent = true;
    const timer = setTimeout(() => {
      actions
        .pricing({
          clientId,
          iceTypeId: values.iceTypeId || null,
          locationId: values.locationId,
          orderDate: values.orderDate,
          deliveryMethod: values.deliveryMethod,
        })
        .then((data) => isCurrent && setPricingResult({ key: pricingKey, data }));
    }, 250);
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [
    needsPricing,
    clientId,
    hasValidDate,
    values.iceTypeId,
    values.locationId,
    values.orderDate,
    values.deliveryMethod,
    pricingKey,
    actions,
  ]);
  const pricing = needsPricing && pricingResult?.key === pricingKey ? pricingResult.data : null;

  const [addressesResult, setAddressesResult] = useState<{
    key: string;
    data: ClientAddressOption[];
  } | null>(null);
  useEffect(() => {
    if (!clientId) return;
    let isCurrent = true;
    actions.clientAddresses(clientId).then((data) => {
      if (!isCurrent) return;
      setAddressesResult({ key: clientId, data });
    });
    return () => {
      isCurrent = false;
    };
  }, [clientId, actions]);
  const addressesLoaded = addressesResult?.key === clientId;
  const addresses = addressesLoaded ? addressesResult.data : [];

  // Адреси доставки: для Нової Пошти лише збережені адреси Нової Пошти (відділення, поштомат чи
  // кур'єр); їх додають у картці клієнта. Нове замовлення одразу підставляє адресу за замовчуванням,
  // менеджер може змінити її у списку. Вибрану вручну адресу не чіпаємо.
  const isNp = values.deliveryMethod === "np";
  // Власна адресна доставка (Роман, 20.11.2026): адреса зі збережених адрес клієнта виду «доставка».
  const isOwn = values.deliveryMethod === "our_delivery";
  const isPickup = values.deliveryMethod === "pickup";
  const fromSaved = isNp || isOwn;
  const savedAddressId =
    !isCreate && !clientChanged && values.deliveryMethod === defaults.deliveryMethod
      ? defaults.addressId
      : "";
  const shownAddresses = addressesFor(addresses, values.deliveryMethod, savedAddressId);
  const autoAddressId =
    (isCreate || clientChanged) && !addressTouched && fromSaved
      ? isNp && draftWarehouse
        ? shownAddresses.find((a) => a.npWarehouseRef === draftWarehouse.warehouseRef)?.id
        : (shownAddresses.find((a) => a.isDefault) ?? shownAddresses[0])?.id
      : undefined;
  const addressId = selectedAddressId(addresses, shownAddresses, autoAddressId ?? values.addressId);
  const chosenAddress = addresses.find((address) => address.id === addressId) ?? null;
  // Адресу прибрали (змінили клієнта чи вибрали «Не вибрано»), а списку, з якого її вибирати, немає:
  // порожнє значення надсилаємо прихованим полем, інакше в замовленні лишиться стара адреса.
  const clearsAddress =
    !isCreate &&
    defaults.addressId !== "" &&
    !addressId &&
    addressesLoaded &&
    shownAddresses.length === 0;
  // Нова Пошта (D260): у новому замовленні адреса (чи позначка) й телефон потрібні завжди, а в
  // наявному коли спосіб став Новою Поштою чи адресу змінили. Записаний телефон стерти не можна.
  const needsNpAddress =
    isCreate || defaults.deliveryMethod !== "np" || addressId !== defaults.addressId;
  const needsNpPhone = needsNpAddress || defaults.recipientPhone !== "";

  // Разова адреса власної доставки: отримувача вказують тут же. Найчастіше це сам клієнт, тож
  // порожні поля показують його основний контакт; він і збережеться, якщо поля не чіпати.
  const isOneOffAddress = isOwn && !addressId;
  const [contactResult, setContactResult] = useState<{
    key: string;
    data: ClientContactOption | null;
  } | null>(null);
  useEffect(() => {
    if (!clientId || !isOneOffAddress) return;
    let isCurrent = true;
    actions.clientContact(clientId).then((data) => {
      if (isCurrent) setContactResult({ key: clientId, data });
    });
    return () => {
      isCurrent = false;
    };
  }, [clientId, isOneOffAddress, actions]);
  // Правку отримувача пам'ятаємо для клієнта, якого правили: інший клієнт знову дає свій контакт.
  const [recipientTouchedFor, setRecipientTouchedFor] = useState<string | null>(null);
  const clientContact = contactResult?.key === clientId ? contactResult.data : null;
  const recipientFromClient =
    isOneOffAddress &&
    recipientTouchedFor !== clientId &&
    clientContact !== null &&
    values.recipientName === "" &&
    values.recipientPhone === "";
  const recipientName = recipientFromClient ? (clientContact.name ?? "") : values.recipientName;
  const recipientPhone =
    recipientFromClient && clientContact.phone
      ? formatPhone(clientContact.phone)
      : values.recipientPhone;
  const showsRecipient = !fromSaved || isOneOffAddress;
  function setRecipient(field: "recipientName" | "recipientPhone", value: string) {
    setRecipientTouchedFor(clientId);
    setValues((current) => ({ ...current, recipientName, recipientPhone, [field]: value }));
  }

  // Бокси клієнта: обираємо, коли тара клієнтська (D164).
  const [ownBoxesResult, setOwnBoxesResult] = useState<{
    key: string;
    data: ClientOwnBoxOption[];
  } | null>(null);
  useEffect(() => {
    if (!clientId) return;
    let isCurrent = true;
    actions.clientOwnBoxes(clientId).then((data) => {
      if (isCurrent) setOwnBoxesResult({ key: clientId, data });
    });
    return () => {
      isCurrent = false;
    };
  }, [clientId, actions]);
  const ownBoxesLoaded = ownBoxesResult?.key === clientId;
  const ownBoxes = ownBoxesLoaded ? ownBoxesResult.data : [];

  // Оренда боксів (D363): наші бокси з позначкою «в оренду». Сума за ціною клієнта, інакше за
  // прайсом оренди; її можна виправити. Сервер рахує те саме за датою замовлення.
  const rentedBoxes = rentLinesOf(values.boxLines);
  const rentKey = JSON.stringify(rentedBoxes);
  const initialRentKey = JSON.stringify(rentLinesOf(defaults.boxLines));
  const [clientRentResult, setClientRentResult] = useState<{
    key: string;
    data: ClientRentOption | null;
  } | null>(null);
  const needsClientRent = canSeeMoney && clientId !== "" && rentedBoxes.length > 0;
  useEffect(() => {
    if (!needsClientRent) return;
    let isCurrent = true;
    actions.clientRentPrice(clientId).then((data) => {
      if (isCurrent) setClientRentResult({ key: clientId, data });
    });
    return () => {
      isCurrent = false;
    };
  }, [needsClientRent, clientId, actions]);
  const clientRentLoaded = clientRentResult?.key === clientId;
  const clientRentPrice = clientRentLoaded ? (clientRentResult.data?.rentPrice ?? null) : null;
  const clientNoDeposit = clientRentLoaded && clientRentResult.data?.noDeposit === true;
  const rentUnitOf = (boxTypeId: string): number | null => {
    const price = clientRentPrice ?? options.boxRentPrices?.[boxTypeId];
    return price ? parseDecimal(price) : null;
  };
  const missingRent = rentedBoxes.filter((line) => rentUnitOf(line.boxTypeId) === null);
  const computedRent =
    rentedBoxes.length > 0 && missingRent.length === 0 && clientRentLoaded
      ? String(
          parseDecimal(
            sumAmounts(
              rentedBoxes.map((line) => lineAmount(line.count, rentUnitOf(line.boxTypeId)!)),
            ),
          ),
        )
      : "";
  const [rentTouched, setRentTouched] = useState(false);
  // Умови оренди в кожного клієнта свої: з іншим клієнтом рахуємо її наново, як і ціну льоду.
  const rentChanged = rentKey !== initialRentKey || (clientChanged && rentedBoxes.length > 0);
  // Не правили ні суми, ні орендованих боксів, ні клієнта: показуємо записану суму й нічого не
  // надсилаємо. Немає ціни в прайсі (замовлення із сайту): записана сума теж лишається.
  const rentShown = rentTouched
    ? values.rentPrice
    : !isCreate && (!rentChanged || (rentKey === initialRentKey && missingRent.length > 0))
      ? defaults.rentPrice
      : computedRent;
  // Застава (D365) за тими самими орендованими боксами: прайс застави, клієнт «Без застави» — нуль.
  const depositUnitOf = (boxTypeId: string): number | null => {
    if (clientNoDeposit) return 0;
    const price = options.boxDepositPrices?.[boxTypeId];
    return price ? parseDecimal(price) : null;
  };
  const missingDeposit = rentedBoxes.filter((line) => depositUnitOf(line.boxTypeId) === null);
  const computedDeposit =
    rentedBoxes.length > 0 && clientRentLoaded
      ? String(
          parseDecimal(
            sumAmounts(
              rentedBoxes.map((line) => lineAmount(line.count, depositUnitOf(line.boxTypeId) ?? 0)),
            ),
          ),
        )
      : "";
  const [depositTouched, setDepositTouched] = useState(false);
  const depositShown = depositTouched
    ? values.depositPrice
    : !isCreate && (!rentChanged || (rentKey === initialRentKey && missingDeposit.length > 0))
      ? defaults.depositPrice
      : computedDeposit;
  const sendsRentBoxes =
    canSeeMoney &&
    (isCreate
      ? rentedBoxes.length > 0
      : rentChanged || ((rentTouched || depositTouched) && rentedBoxes.length > 0));
  const showsDeposit = canSeeMoney && (rentedBoxes.length > 0 || defaults.depositPrice !== "");
  const showsRent = canSeeMoney && (rentedBoxes.length > 0 || defaults.rentPrice !== "");
  const rentLabelOf = (boxTypeId: string): string | null => {
    const unit = rentUnitOf(boxTypeId);
    if (!clientRentLoaded && clientId) return null;
    return unit === null
      ? "Ціни оренди для цього бокса немає: впишіть суму оренди нижче."
      : `Оренда ${formatMoney(unit)} за відправку${clientRentPrice ? " (ціна клієнта)" : ""}, потім бокс повертають.`;
  };

  // Ціни за прайсом для інших видів льоду (D269): для підказки в полі й для суми.
  const extraTypeIds = values.extraIce.map((line) => line.iceTypeId).filter(Boolean);
  const extraKey = JSON.stringify([clientId, values.locationId, values.orderDate, extraTypeIds]);
  const [extraPricing, setExtraPricing] = useState<{
    key: string;
    data: Record<string, string>;
  } | null>(null);
  useEffect(() => {
    const [client, locationId, date, types] = JSON.parse(extraKey) as [
      string,
      string,
      string,
      string[],
    ];
    if (!canSeeMoney || !client || !locationId || !isIsoDate(date) || types.length === 0) return;
    let isCurrent = true;
    Promise.all(
      types.map(async (iceTypeId) => {
        const result = await actions.pricing({
          clientId: client,
          iceTypeId,
          locationId,
          orderDate: date,
          deliveryMethod: null,
        });
        return [iceTypeId, result?.pricePerKg ?? ""] as const;
      }),
    ).then((entries) => {
      if (isCurrent) setExtraPricing({ key: extraKey, data: Object.fromEntries(entries) });
    });
    return () => {
      isCurrent = false;
    };
  }, [canSeeMoney, extraKey, actions]);
  const listPrices = extraPricing?.key === extraKey ? extraPricing.data : {};
  /** Ціна іншого виду, якщо її не вписали: записана в замовленні, інакше за прайсом. */
  const autoIcePrice = (iceTypeId: string): string => {
    const saved = isCreate || clientChanged ? undefined : currentIcePrices?.[iceTypeId];
    const value = saved ?? listPrices[iceTypeId];
    return value ? String(parseDecimal(value)) : "";
  };

  const duplicatesKey = JSON.stringify([clientId, values.orderDate, values.iceTypeId]);
  const [duplicatesResult, setDuplicatesResult] = useState<{
    key: string;
    data: DuplicateOrder[];
  } | null>(null);
  useEffect(() => {
    if (!isCreate || !clientId || !hasValidDate) return;
    let isCurrent = true;
    const timer = setTimeout(() => {
      actions
        .findDuplicates({
          clientId,
          orderDate: values.orderDate,
          iceTypeId: values.iceTypeId || null,
        })
        .then((data) => isCurrent && setDuplicatesResult({ key: duplicatesKey, data }));
    }, 300);
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [
    isCreate,
    clientId,
    hasValidDate,
    values.orderDate,
    values.iceTypeId,
    duplicatesKey,
    actions,
  ]);
  const duplicates = duplicatesResult?.key === duplicatesKey ? duplicatesResult.data : [];

  const [templateResult, setTemplateResult] = useState<{
    key: string;
    data: OrderTemplate | null;
  } | null>(null);
  useEffect(() => {
    if (!isCreate || !clientId) return;
    let isCurrent = true;
    actions
      .repeatLast(clientId)
      .then((data) => isCurrent && setTemplateResult({ key: clientId, data }));
    return () => {
      isCurrent = false;
    };
  }, [isCreate, clientId, actions]);
  const template = templateResult?.key === clientId ? templateResult.data : null;

  function applyTemplate(source: OrderTemplate) {
    setValues((current) => ({
      ...current,
      locationId: source.locationId,
      iceTypeId: source.iceTypeId ?? "",
      kgSold: String(parseDecimal(source.kgSold)),
      extraIce: source.extraIce.map((line, index) => ({
        key: index + 1,
        iceTypeId: line.iceTypeId,
        kgSold: String(parseDecimal(line.kgSold)),
        kgToProduce: "",
        produceTouched: false,
        price: "",
      })),
      sourceId: source.sourceId ?? "",
      deliveryMethod: source.deliveryMethod,
      addressId: source.addressId ?? "",
      deliveryText: source.deliveryText ?? "",
      timeWindow: source.timeWindow ?? "",
      recipientName: source.recipientName ?? "",
      recipientPhone: source.recipientPhone ?? "",
      boxLines: source.boxLines.map((line, index) => ({
        key: index + 1,
        owner: (line.clientOwnBoxId ? "client" : "ours") as "ours" | "client",
        boxTypeId: line.boxTypeId ?? "",
        clientOwnBoxId: line.clientOwnBoxId ?? "",
        count: String(line.count),
      })),
      boxOwnership: source.boxOwnership,
      // «Не вказано» не переносимо: спосіб треба вибрати (D258).
      paymentKind: source.paymentKind === "unknown" ? current.paymentKind : source.paymentKind,
    }));
    setToProduceTouched(false);
    setPrice("");
    setAddressTouched(true);
    setTemplateApplied(true);
  }

  // --- Що показати й що надіслати.
  const kg = parseDecimal(values.kgSold);
  // Більше, ніж вміщають бокси, не пропонуємо (D165): сума «кількість × місткість» за рядками тари;
  // якщо в якогось рядка місткість невідома, обмеження немає.
  let maxKg: number | null = 0;
  for (const line of values.boxLines) {
    const count = parseInt(line.count, 10);
    if (!(count > 0) || (!line.boxTypeId && !line.clientOwnBoxId)) continue;
    // Сосуди Дюара для азоту лід не вміщають: у місткість не входять.
    const isDewar = line.clientOwnBoxId
      ? ownBoxes.find((box) => box.id === line.clientOwnBoxId)?.kind === "dewar"
      : options.boxTypes.find((type) => type.id === line.boxTypeId)?.kind === "dewar";
    if (isDewar) continue;
    const capacity = Number(
      line.clientOwnBoxId
        ? ownBoxes.find((box) => box.id === line.clientOwnBoxId)?.capacityKg
        : options.boxTypes.find((type) => type.id === line.boxTypeId)?.capacityKg,
    );
    if (!(capacity > 0)) {
      maxKg = null;
      break;
    }
    maxKg += capacity * count;
  }
  if (maxKg === 0) maxKg = null;
  // У зміні поле показує записане число, доки не змінять того, від чого залежить підказка (П14).
  const produceState = isCreate
    ? null
    : produceAfterEdit({
        suggested: produce?.suggested === true,
        savedClientId: initialClient?.id ?? "",
        saved: defaults,
        clientId,
        values,
      });
  // Надбавка нового клієнта приходить разом із ціною, свого вже передала сторінка зміни.
  const percent =
    isCreate || clientChanged ? (pricing?.markupPercent ?? 0) : (produce?.markupPercent ?? 0);
  // Дробові кг (D354): на телефоні в полях кг клавіатура з комою.
  const fractionalKg =
    isCreate || clientChanged ? (pricing?.fractionalKg ?? false) : (produce?.fractionalKg ?? false);
  const kgInputMode = fractionalKg ? "decimal" : "numeric";
  const suggestions = computeLinesProduce(
    [values.kgSold, ...values.extraIce.map((line) => line.kgSold)].map((value) => {
      const number = parseDecimal(value);
      return Number.isFinite(number) ? number : 0;
    }),
    percent,
    maxKg,
  );
  const suggestedToProduce = suggestions[0]!;
  const showsSuggestion =
    !toProduceTouched && (isCreate ? suggestedToProduce > 0 : produceState === "recalculated");
  const toProduceShown = showsSuggestion ? String(suggestedToProduce) : values.kgToProduce;
  // «Виготовити» інших видів (D269): за тими самими правилами, що й сервер.
  const extraProduceShown = values.extraIce.map((line, index) => {
    if (line.produceTouched) return line.kgToProduce;
    const saved =
      defaults.extraIce.find((entry) => entry.iceTypeId === line.iceTypeId) ??
      (defaults.iceTypeId === line.iceTypeId ? defaults : undefined);
    const wasSuggested =
      produce?.suggestedByType?.[line.iceTypeId] ??
      (line.iceTypeId === defaults.iceTypeId && produce?.suggested === true);
    if (!isCreate && saved && (produceState === "unchanged" || !wasSuggested)) {
      return saved.kgToProduce;
    }
    return suggestions[index + 1]! > 0 ? String(suggestions[index + 1]) : "";
  });

  const manualPrice = price.trim() === "" ? null : parseDecimal(price);
  const autoPrice = pricing?.pricePerKg ? parseDecimal(pricing.pricePerKg) : null;
  const currentPriceNumber = currentPrice ? parseDecimal(currentPrice) : null;
  const effectivePrice = manualPrice ?? autoPrice ?? currentPriceNumber ?? 0;
  // Бокси на продаж: ціна з прайсу боксів або вписана вручну.
  const boxSalesTotals = values.boxSales.map((sale) => {
    const qty = parseInt(sale.qty, 10);
    const manual = sale.price.trim() === "" ? null : parseDecimal(sale.price);
    const auto = options.boxPrices?.[sale.boxTypeId];
    const unit = manual ?? (auto ? parseDecimal(auto) : 0);
    return qty > 0 && sale.boxTypeId ? lineAmount(qty, unit) : "0.00";
  });
  // Товари без типів (рідкий азот): кількість × ціна з прайсу товару чи вписана вручну.
  const productTotals = values.products.map((line) => {
    const product = options.products?.find((candidate) => candidate.code === line.code);
    const qty = parseDecimal(line.qty);
    const unit =
      line.price.trim() !== ""
        ? parseDecimal(line.price)
        : product?.price
          ? parseDecimal(product.price)
          : 0;
    return product && qty > 0 ? lineAmount(qty, unit) : "0.00";
  });
  // Способи доставки, які не дозволяє хоча б один вибраний товар (азот: без Нової Пошти).
  const blockedMethods = new Set<string>();
  for (const line of values.products) {
    const product = options.products?.find((candidate) => candidate.code === line.code);
    if (!product?.allowedDeliveryMethods || !(parseDecimal(line.qty) > 0)) continue;
    for (const method of Object.keys(DELIVERY_METHOD_LABELS)) {
      if (!product.allowedDeliveryMethods.includes(method)) blockedMethods.add(method);
    }
  }
  const chargesDelivery = canChargeDelivery(values.deliveryMethod);
  const deliveryPrice = parseDecimal(values.deliveryPrice);
  const rentPrice = parseDecimal(rentShown);
  const depositPrice = parseDecimal(depositShown);
  const extraIceTotals = values.extraIce.map((line) => {
    const qty = parseDecimal(line.kgSold);
    const unit = parseDecimal(line.price.trim() || autoIcePrice(line.iceTypeId));
    return qty > 0 && unit > 0 ? lineAmount(qty, unit) : "0.00";
  });
  const total = sumAmounts([
    lineAmount(Number.isFinite(kg) ? kg : 0, effectivePrice),
    ...extraIceTotals,
    ...boxSalesTotals,
    ...productTotals,
    chargesDelivery && deliveryPrice > 0 ? lineAmount(1, deliveryPrice) : "0.00",
    rentPrice > 0 ? lineAmount(1, rentPrice) : "0.00",
    depositPrice > 0 ? lineAmount(1, depositPrice) : "0.00",
  ]);

  const coreLocked = policy.core === "none";
  const isDisabled = !isCreate && coreLocked;
  const priceLocked = policy.price !== "free";
  const produceHint = toProduceTouched
    ? "Виправлено вручну: надбавка вже не перераховується."
    : produceState === "unchanged"
      ? `Записане в замовленні.${policy.produce ? " Можна змінити." : ""}`
      : produceState === "kept"
        ? "Записане число не є підказкою, тому само не перераховується. Можна змінити."
        : percent > 0
          ? `Підказка: продано ${formatNumber(kg || 0)} кг + надбавка ${percent}%. Можна змінити.`
          : "Підказка: без надбавки. Можна змінити.";

  return (
    <Form action={formAction}>
      {orderId ? <input type="hidden" name="id" value={orderId} /> : null}

      {/* «Змінити» без нового вибору: порожнє поле сервер відхиляє, а не лишає попереднього. */}
      {!isCreate && canPickClient && !client ? (
        <input type="hidden" name="clientId" value="" />
      ) : null}
      {canPickClient ? (
        <ClientPicker
          value={client}
          onChange={pickClient}
          searchClients={actions.searchClients}
          fromRequest={
            newClientHref && initialClient
              ? { href: newClientHref, placeholderId: initialClient.id }
              : undefined
          }
        />
      ) : client ? (
        <div className="flex flex-col gap-1.5">
          <Text variant="label">Клієнт</Text>
          <Text variant="muted">
            {client.code} · {client.name}
          </Text>
        </div>
      ) : null}

      {isCreate && client && template && !templateApplied ? (
        <MainButton variant="outline" onClick={() => applyTemplate(template)}>
          Як минулого разу{template.fromNumber ? `: замовлення № ${template.fromNumber}` : ""}
        </MainButton>
      ) : null}
      {isCreate && templateApplied ? (
        <Text variant="muted">
          Дані взято з минулого замовлення. Перевірте їх: дата нова, ціни за чинним прайсом, ціни
          додаткових позицій треба вказати.
        </Text>
      ) : null}

      <fieldset disabled={isDisabled} className="flex min-w-0 flex-col gap-4 border-0 p-0">
        <SectionTitle>Коли і звідки</SectionTitle>
        <CustomizedInput
          name="orderDate"
          type="date"
          label="Дата виконання"
          value={values.orderDate}
          onChange={(event) => set("orderDate", event.target.value)}
          min={isCreate ? minDate : undefined}
          required
        />
        <CustomizedSelect
          name="locationId"
          label="Локація"
          options={options.locations.map((item) => ({ value: item.id, label: item.name }))}
          value={values.locationId}
          onChange={(event) => set("locationId", event.target.value)}
          hint="Де замовлення виготовляють і відправляють."
        />

        <SectionTitle>Лід</SectionTitle>
        <CustomizedSelect
          name="iceTypeId"
          label="Тип льоду"
          options={[
            { value: "", label: "Не вказано" },
            ...options.iceTypes.map((item) => ({ value: item.id, label: item.name })),
          ]}
          value={values.iceTypeId}
          onChange={(event) => set("iceTypeId", event.target.value)}
        />
        <CustomizedInput
          name="kgSold"
          label="Продано"
          unit="кг"
          inputMode={kgInputMode}
          autoComplete="off"
          value={values.kgSold}
          onChange={(event) => set("kgSold", event.target.value)}
        />
      </fieldset>

      <fieldset
        disabled={!isCreate && !policy.produce}
        className="flex min-w-0 flex-col gap-4 border-0 p-0"
      >
        <CustomizedInput
          // Поле без назви не надсилається: поки «виготовити» не виправлено вручну, його рахує сервер.
          name={toProduceTouched ? "kgToProduce" : ""}
          label="Виготовити"
          unit="кг"
          inputMode={kgInputMode}
          autoComplete="off"
          value={toProduceShown}
          onChange={(event) => {
            setToProduceTouched(true);
            set("kgToProduce", event.target.value);
          }}
          hint={produceHint}
        />
        <Text variant="muted">{INLINE_HINTS.orderKg}</Text>
      </fieldset>

      {canSeeMoney ? (
        <fieldset
          disabled={isDisabled || priceLocked}
          className="flex min-w-0 flex-col gap-4 border-0 p-0"
        >
          <CustomizedInput
            // Порожня ціна не надсилається: тоді діє ціна за прайсом.
            name={price.trim() === "" ? "" : "price"}
            label="Ціна, ₴/кг"
            inputMode="decimal"
            autoComplete="off"
            placeholder={
              autoPrice !== null
                ? String(autoPrice)
                : currentPriceNumber !== null
                  ? String(currentPriceNumber)
                  : "75"
            }
            value={price}
            onChange={(event) => setPrice(event.target.value)}
            hint={
              priceLocked && !isCreate
                ? "Після підтвердження ціну змінює власник через «Змінити ціну» на картці замовлення."
                : pricing?.pricePerKg
                  ? `Ціна ${formatPricePerKg(pricing.pricePerKg)} (${priceSourceLabel(pricing.source)}). Залиште порожнім, щоб взяти її, або вкажіть свою.`
                  : isCreate && client && values.iceTypeId && pricing
                    ? "Для цього клієнта й типу льоду ціни немає: внесіть її в прайс чи в картку клієнта або вкажіть тут."
                    : currentPriceNumber !== null
                      ? `Зараз ${formatPricePerKg(currentPriceNumber)}. Вкажіть, щоб змінити.`
                      : "Ціну підставимо за прайсом, коли оберете клієнта й тип льоду."
            }
          />
        </fieldset>
      ) : null}

      <fieldset disabled={isDisabled} className="flex min-w-0 flex-col gap-4 border-0 p-0">
        <OrderIceLinesField
          lines={values.extraIce}
          onChange={(lines) => set("extraIce", lines)}
          iceTypes={options.iceTypes}
          mainIceTypeId={values.iceTypeId}
          produceShown={extraProduceShown}
          pricePlaceholder={autoIcePrice}
          showPrices={canSeeMoney}
          priceLocked={priceLocked}
          fractionalKg={fractionalKg}
        />
      </fieldset>

      {isCreate && duplicates.length > 0 ? (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-col gap-2 rounded-field bg-status-in-production px-4 py-3 text-body text-status-in-production-text"
        >
          <p className="font-bold">Схоже замовлення вже є</p>
          <ul className="flex flex-col gap-1">
            {duplicates.map((duplicate) => (
              <li key={duplicate.id}>
                <MainLink href={`/orders/${duplicate.id}`}>№ {duplicate.number ?? "—"}</MainLink> (
                {ORDER_STATUS_LABELS[duplicate.status].toLowerCase()},{" "}
                {formatNumber(parseDecimal(duplicate.kgSold))} кг)
              </li>
            ))}
          </ul>
          <p>Якщо це інше замовлення, просто збережіть: нічого не заблоковано.</p>
        </div>
      ) : null}

      <fieldset disabled={isDisabled} className="flex min-w-0 flex-col gap-4 border-0 p-0">
        <SectionTitle>Доставка</SectionTitle>
        <ChoiceGroup
          name="deliveryMethod"
          label="Спосіб доставки"
          options={Object.entries(DELIVERY_METHOD_LABELS)
            .filter(
              ([value]) =>
                ((SELECTABLE_DELIVERY_METHODS as readonly string[]).includes(value) ||
                  value === values.deliveryMethod) &&
                !blockedMethods.has(value),
            )
            .map(([value, label]) => ({ value, label }))}
          value={values.deliveryMethod}
          onChange={(value) => set("deliveryMethod", value)}
        />
        {canSeeMoney && chargesDelivery ? (
          <CustomizedInput
            name="deliveryPrice"
            label="Платна доставка"
            unit="₴"
            inputMode="decimal"
            autoComplete="off"
            value={values.deliveryPrice}
            onChange={(event) => set("deliveryPrice", event.target.value)}
            hint="Лише якщо доставка не входить у ціну льоду. Додається до суми замовлення й готівки водія."
          />
        ) : null}
        {fromSaved ? (
          shownAddresses.length > 0 ? (
            <>
              <CustomizedSelect
                name="addressId"
                label={isNp ? "Адреса Нової Пошти" : "Адреса доставки"}
                options={[
                  { value: "", label: "Не вибрано" },
                  ...shownAddresses.map((address) => ({ value: address.id, label: address.text })),
                ]}
                value={addressId}
                onChange={(event) => {
                  setAddressTouched(true);
                  setValues((current) => withPickedAddress(current, event.target.value));
                }}
                hint={
                  isNp
                    ? "Відділення, поштомат чи адреса для кур'єра з картки клієнта."
                    : "Адреса власної доставки з картки клієнта. Разову адресу впишіть нижче."
                }
              />
              {chosenAddress?.recipientName ? (
                <Text variant="muted">
                  Отримувач: {chosenAddress.recipientName}
                  {chosenAddress.recipientPhone ? `, ${chosenAddress.recipientPhone}` : ""}
                </Text>
              ) : null}
              {chosenAddress?.recipientCompany || chosenAddress?.recipientEdrpou ? (
                <Text variant="muted">
                  Юрособа-отримувач:{" "}
                  {[
                    chosenAddress.recipientCompany,
                    chosenAddress.recipientEdrpou
                      ? `ЄДРПОУ ${chosenAddress.recipientEdrpou}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </Text>
              ) : null}
            </>
          ) : isNp && draftWarehouse ? null : clientId ? (
            // Поки список не прийшов, не кажемо, що адрес немає. У полях лише для читання
            // (старший локації, D58) додати адресу не пропонуємо: вибрати її тут не можна.
            addressesLoaded ? (
              <Text variant="muted">
                {isNp
                  ? "У клієнта немає збережених адрес Нової Пошти."
                  : "У клієнта немає збережених адрес доставки. Разову адресу впишіть нижче."}
                {isDisabled ? null : (
                  <>
                    {" "}
                    <Link
                      href={`/clients/${clientId}?tab=addresses`}
                      className="font-semibold text-navy underline"
                    >
                      Додайте адресу в картці клієнта
                    </Link>{" "}
                    (вкладка «Адреси») і поверніться сюди: список оновиться після повторного вибору
                    клієнта.
                  </>
                )}
              </Text>
            ) : null
          ) : (
            <Text variant="muted">Спочатку оберіть клієнта, щоб вибрати його адресу.</Text>
          )
        ) : null}
        {isNp && !addressId && draftWarehouse ? (
          <Text variant="muted">
            Відділення із заявки: {draftWarehouse.text}. Після «Підтвердити» воно збережеться в
            картці клієнта.
          </Text>
        ) : null}
        {clearsAddress ? <input type="hidden" name="addressId" value="" /> : null}
        {isNp ? (
          <CustomizedSelect
            name="npPayer"
            label="Хто платить за доставку"
            options={NP_PAYER_OPTIONS}
            value={values.npPayer}
            onChange={(event) => set("npPayer", event.target.value)}
            hint={
              values.npPayer === "ThirdPerson"
                ? "Платить компанія, вибрана для локації на екрані «Нова Пошта», безготівкою."
                : "Зазвичай одержувач. З цим платником створюється ТТН, і на «ТТН на день» теж."
            }
          />
        ) : null}
        {isNp && !addressId && needsNpAddress ? (
          <Checkbox
            name="npAddressPending"
            label="Адреса потребує уточнення: накладну створять, коли адресу додадуть"
            // Не `checked`: скидання форми після дії (і після помилки) зняло б позначку, а
            // `defaultChecked`, що йде за станом, повертає її.
            defaultChecked={npAddressPending}
            onChange={(event) => setNpAddressPending(event.target.checked)}
          />
        ) : null}
        {isNp && !chosenAddress?.recipientPhone ? (
          <PhoneField
            name="recipientPhone"
            label="Телефон отримувача"
            value={values.recipientPhone}
            onChange={(event) => set("recipientPhone", event.target.value)}
            hint="Для Нової Пошти обов'язковий: український номер +380."
            required={needsNpPhone}
          />
        ) : null}
        {!fromSaved && shownAddresses.length > 0 ? (
          <CustomizedSelect
            name="addressId"
            label={isPickup ? "Адреса клієнта (необов'язково)" : "Адреса клієнта"}
            options={[
              { value: "", label: "Не вибрано" },
              ...shownAddresses.map((address) => ({ value: address.id, label: address.text })),
            ]}
            value={addressId}
            onChange={(event) => {
              setAddressTouched(true);
              set("addressId", event.target.value);
            }}
          />
        ) : null}
        {isOwn || (!fromSaved && !isPickup) ? (
          <CustomizedInput
            name="deliveryText"
            label={isOwn ? "Адреса для цього замовлення" : "Адреса текстом"}
            as="textarea"
            value={values.deliveryText}
            onChange={(event) => {
              if (isOwn) setAddressTouched(true);
              setValues((current) => withAddressText(current, event.target.value));
            }}
            hint={
              isOwn
                ? "Разова адреса: у картці клієнта не зберігається. Адреса зі списку й цей текст замінюють один одного."
                : undefined
            }
          />
        ) : null}
        {!isNp ? (
          <OrderTimeWindowField
            value={values.timeWindow}
            original={defaults.timeWindow}
            onChange={(value) => set("timeWindow", value)}
          />
        ) : null}
        {showsRecipient ? (
          <CustomizedInput
            name="recipientName"
            label="Отримувач"
            autoComplete="off"
            value={recipientName}
            onChange={(event) => setRecipient("recipientName", event.target.value)}
          />
        ) : null}
        {showsRecipient ? (
          <PhoneField
            name="recipientPhone"
            label="Телефон отримувача"
            value={recipientPhone}
            onChange={(event) => setRecipient("recipientPhone", event.target.value)}
            hint={
              recipientFromClient
                ? "Підставлено контакт клієнта. Якщо приймає інша людина, змініть ім'я й телефон."
                : undefined
            }
          />
        ) : null}

        <SectionTitle>Тара й оплата</SectionTitle>
        <OrderBoxesField
          lines={values.boxLines}
          onChange={(lines) => set("boxLines", lines)}
          boxTypes={options.boxTypes.filter((type) => !type.isClientOwned)}
          ownBoxes={ownBoxes}
          ownBoxesLoaded={ownBoxesLoaded}
          clientId={clientId}
          canRent={canSeeMoney}
          rentableTypeIds={options.boxTypes
            .filter((type) => !type.isClientOwned && type.kind !== "dewar")
            .map((type) => type.id)}
          rentPriceLabel={rentLabelOf}
        />
        {sendsRentBoxes ? <input type="hidden" name="rentBoxesJson" value={rentKey} /> : null}
        {showsRent ? (
          <CustomizedInput
            // Поле надсилаємо, лише коли оренду міняли: інакше сервер її не чіпає.
            name={rentTouched || sendsRentBoxes ? "rentPrice" : ""}
            label="Оренда бокса"
            unit="₴"
            inputMode="decimal"
            autoComplete="off"
            value={rentShown}
            onChange={(event) => {
              setRentTouched(true);
              set("rentPrice", event.target.value);
            }}
            hint={
              rentedBoxes.length > 0 && missingRent.length > 0 && !rentTouched
                ? "Для частини боксів ціни оренди немає: впишіть суму за всі орендовані бокси."
                : "За всі орендовані бокси, входить у суму замовлення. Рахується за ціною клієнта чи прайсом, можна виправити."
            }
          />
        ) : null}
        {showsDeposit ? (
          <CustomizedInput
            // Як і оренду, надсилаємо лише коли заставу чи орендовані бокси міняли.
            name={depositTouched || sendsRentBoxes ? "depositPrice" : ""}
            label="Застава за бокси"
            unit="₴"
            inputMode="decimal"
            autoComplete="off"
            placeholder={clientNoDeposit ? "0" : undefined}
            value={depositShown}
            onChange={(event) => {
              setDepositTouched(true);
              set("depositPrice", event.target.value);
            }}
            hint={
              clientNoDeposit && !depositTouched
                ? "Клієнт без застави (домовленість у картці клієнта). Можна вписати суму, якщо цього разу її беруть."
                : rentedBoxes.length > 0 && missingDeposit.length > 0 && !depositTouched
                  ? "Для частини боксів застави в прайсі немає, за них її не рахуємо. Можна вписати суму за всі бокси."
                  : "Входить у суму замовлення й борг, але не у виручку. Повертають, коли клієнт віддасть бокси. 0 — без застави."
            }
          />
        ) : null}
        <SectionTitle>Інші товари</SectionTitle>
        <OrderProductsField
          lines={values.products}
          onChange={(lines) => set("products", lines)}
          products={options.products ?? []}
          showPrices={canSeeMoney}
        />

        <SectionTitle>Продаж боксів</SectionTitle>
        <OrderBoxSalesField
          sales={values.boxSales}
          onChange={(sales) => set("boxSales", sales)}
          boxTypes={options.boxTypes.filter((type) => !type.isClientOwned && type.kind !== "dewar")}
          prices={options.boxPrices ?? {}}
          showPrices={canSeeMoney}
        />

        <CustomizedSelect
          name="paymentKind"
          label="Спосіб оплати"
          options={[
            { value: "", label: "Оберіть спосіб оплати" },
            ...SELECTABLE_PAYMENT_KINDS.map((value) => ({
              value,
              label: PAYMENT_KIND_LABELS[value],
            })),
          ]}
          value={values.paymentKind}
          onChange={(event) => {
            setPaymentTouched(true);
            set("paymentKind", event.target.value);
          }}
          hint="Підставляється з картки клієнта: звичайний спосіб оплати, а без нього тип ФОП чи ТОВ."
          required
        />
        <CustomizedSelect
          name="sourceId"
          label="Джерело"
          options={[
            { value: "", label: isCreate ? "Оберіть джерело" : "Не вказано" },
            ...options.sources.map((item) => ({ value: item.id, label: item.name })),
          ]}
          value={values.sourceId}
          onChange={(event) => set("sourceId", event.target.value)}
          required={isCreate}
        />
      </fieldset>

      <SectionTitle>Коментарі</SectionTitle>
      <fieldset
        disabled={!isCreate && !policy.comment}
        className="flex min-w-0 flex-col gap-4 border-0 p-0"
      >
        <CustomizedInput
          name="comment"
          label="Коментар для виробництва"
          as="textarea"
          value={values.comment}
          onChange={(event) => set("comment", event.target.value)}
          hint="Його бачать і на виробництві."
        />
      </fieldset>
      {canSeeInternal ? (
        <fieldset
          disabled={!isCreate && !policy.internalComment}
          className="flex min-w-0 flex-col gap-4 border-0 p-0"
        >
          <CustomizedInput
            name="internalComment"
            label="Внутрішній коментар"
            as="textarea"
            value={values.internalComment}
            onChange={(event) => set("internalComment", event.target.value)}
            hint="Лише для власника й менеджерів."
          />
        </fieldset>
      ) : null}

      {!isCreate && policy.core === "owner_note" ? (
        <CustomizedInput
          name="note"
          label="Причина зміни"
          as="textarea"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          hint="Замовлення вже запаковане: зміна й причина лишаються в історії."
          required
        />
      ) : null}

      {canSeeMoney ? (
        <Card className="flex items-baseline justify-between gap-3">
          <Text variant="label">Сума замовлення</Text>
          <Text variant="kpi" className="font-extrabold">
            {formatMoney(parseDecimal(total))}
          </Text>
        </Card>
      ) : null}

      <FormMessage state={state} />
      <MainButton
        type="submit"
        isLoading={isPending}
        loadingText="Зберігаємо…"
        disabled={isCreate && !client}
      >
        {submitLabel}
      </MainButton>
      {isCreate && !client ? <Text variant="muted">Спершу виберіть клієнта.</Text> : null}
    </Form>
  );
}
