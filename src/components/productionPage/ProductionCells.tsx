import type { ReactNode } from "react";
import { DELIVERY_METHOD_LABELS } from "@/constants/orders";
import type { ProductionCard } from "@/server/production";
import { cn } from "@/utils/cn";
import { withoutMethodName } from "@/utils/delivery";
import { telHref } from "@/utils/mapLinks";
import { parseDecimal } from "@/utils/orderMath";
import { formatPhone } from "@/utils/phone";
import { describeBoxes, formatKgPlain } from "@/utils/productionView";
import Tag from "../shared/chips/Tag";

/**
 * Вміст комірок таблиці цеху (D387): спільний для комп'ютера, режиму «на стіні» й телефона, щоб усі
 * три показували те саме.
 */

/** Другорядний рядок. Порожнього рядка немає. */
export function CellNote({ children }: { children: ReactNode }) {
  return children ? <span className="max-w-full text-grey-text">{children}</span> : null;
}

/** Код клієнта, номер замовлення й локація, коли черга охоплює кілька. */
export const orderCaption = (card: ProductionCard, showLocation: boolean) =>
  [card.clientCode, `№ ${card.number ?? "—"}`, showLocation ? card.locationName : null]
    .filter(Boolean)
    .join(" · ");

/** Види льоду замовлення (D269): один чи кілька; без льоду порожньо. */
export function iceOf(card: ProductionCard) {
  if (card.iceLines.length > 1) return card.iceLines;
  const { iceTypeId, iceTypeName, kgSold, kgToProduce } = card;
  const hasIce = parseDecimal(kgToProduce) > 0 || parseDecimal(kgSold) > 0 || Boolean(iceTypeName);
  return hasIce ? [{ iceTypeId, iceTypeName, kgSold, kgToProduce }] : [];
}

/** Число кілограмів: ширину дає комірка, цифри вирівняні по правому краю, тож стоять рівно. */
export function KgValue({ kg, className }: { kg: string; className?: string }) {
  return (
    <span className={cn("text-right whitespace-nowrap tabular-nums", className)}>
      {formatKgPlain(parseDecimal(kg))}
      <small className="ml-1 text-unit font-semibold text-grey-text">кг</small>
    </span>
  );
}

/** Скільки продано, коли виготовити треба іншу кількість. */
export const soldNote = (line: { kgSold: string; kgToProduce: string }) =>
  parseDecimal(line.kgSold) !== parseDecimal(line.kgToProduce)
    ? `продано ${formatKgPlain(parseDecimal(line.kgSold))} кг`
    : null;

/** Як і коли віддаємо: «Самовивіз · 12:30-13:00». */
export function DeliveryMethod({ card }: { card: ProductionCard }) {
  return (
    <span className="max-w-full">
      <span className="font-semibold text-navy">{DELIVERY_METHOD_LABELS[card.deliveryMethod]}</span>
      {card.timeWindow ? (
        <>
          {" · "}
          <span className="whitespace-nowrap">{card.timeWindow}</span>
        </>
      ) : null}
    </span>
  );
}

/** Адреса без повтору способу доставки: «Самовивіз» двічі не пишемо. */
export function deliveryWhere(card: ProductionCard): string | null {
  const method = DELIVERY_METHOD_LABELS[card.deliveryMethod];
  const where =
    card.deliveryMethod === "pickup"
      ? card.deliveryPlace
      : withoutMethodName(method, card.deliveryPlace);
  return where === method ? null : where;
}

/**
 * Телефон отримувача; не на стіні це посилання. У щільній картці телефона рядок нижчий, тож зона
 * натискання виходить за нього далі, щоб лишитись не меншою за 44 px.
 */
function RecipientPhone({
  card,
  isLink,
  isCompact = false,
}: {
  card: ProductionCard;
  isLink: boolean;
  isCompact?: boolean;
}) {
  if (!card.recipientPhone) return null;
  const phone = formatPhone(card.recipientPhone);
  const callHref = telHref(card.recipientPhone);
  return isLink && callHref ? (
    <a
      href={callHref}
      className={cn(
        "relative font-semibold whitespace-nowrap text-blue after:absolute",
        isCompact ? "after:-inset-4" : "after:-inset-3",
      )}
    >
      {phone}
    </a>
  ) : (
    <span className="whitespace-nowrap">{phone}</span>
  );
}

/** Куди й кому: адреса, отримувач, телефон, кожне своїм рядком. */
export function DeliveryDetails({ card, isLink }: { card: ProductionCard; isLink: boolean }) {
  return (
    <>
      <CellNote>{deliveryWhere(card)}</CellNote>
      <CellNote>{card.recipientName}</CellNote>
      {card.recipientPhone ? (
        <CellNote>
          <RecipientPhone card={card} isLink={isLink} />
        </CellNote>
      ) : null}
    </>
  );
}

/** Тара, коробки на продаж, товари цеху й видані бокси. */
function boxNotes(card: ProductionCard): string[] {
  return [
    describeBoxes(card),
    card.boxSales.length > 0
      ? `На продаж: ${card.boxSales.map((sale) => `${sale.name} × ${sale.count}`).join(", ")}`
      : null,
    ...card.workshopProducts.map(
      (product) => `${product.name}: ${parseDecimal(String(product.qty))} ${product.unit}`,
    ),
    card.boxesNeeded > 0 ? `Бокси: ${card.boxesIssued} з ${card.boxesNeeded}` : null,
  ].filter((note) => note !== null);
}

/** Коментар до замовлення: завжди на жовтому тлі, щоб не загубився. */
export function CardComment({ card, className }: { card: ProductionCard; className?: string }) {
  return card.comment ? (
    <span
      className={cn(
        "max-w-full rounded-lg bg-amber-soft px-2 py-1 font-semibold text-navy",
        className,
      )}
    >
      {card.comment}
    </span>
  ) : null;
}

/** Тара, товари цеху, видані бокси й коментар, кожне своїм рядком. */
export function BoxesAndComment({ card }: { card: ProductionCard }) {
  return (
    <>
      {boxNotes(card).map((note) => (
        <CellNote key={note}>{note}</CellNote>
      ))}
      <CardComment card={card} />
    </>
  );
}

/** Щільно для телефона (D404): отримувач з телефоном одним рядком, тара й товари другим. */
export function CompactDetails({ card }: { card: ProductionCard }) {
  return (
    <>
      {card.recipientName || card.recipientPhone ? (
        <CellNote>
          {card.recipientName}
          {card.recipientName && card.recipientPhone ? " · " : null}
          <RecipientPhone card={card} isLink isCompact />
        </CellNote>
      ) : null}
      <CellNote>{boxNotes(card).join(" · ")}</CellNote>
    </>
  );
}

/** Мітка «Нове» з хрестиком (D347); на стіні без хрестика. */
export function NewTag({
  card,
  onDismiss,
  size,
}: {
  card: ProductionCard;
  onDismiss?: () => void;
  size?: "md" | "sm";
}) {
  return (
    <Tag
      variant="green"
      size={size}
      onDismiss={onDismiss}
      dismissLabel={`Прибрати «Нове»: ${card.clientName}`}
    >
      Нове
    </Tag>
  );
}
