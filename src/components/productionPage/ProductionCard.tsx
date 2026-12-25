"use client";

import { ReactNode } from "react";
import { cn } from "@/utils/cn";
import { DELIVERY_METHOD_LABELS } from "@/constants/orders";
import type { ProductionCard as ProductionCardData } from "@/server/production";
import { formatPhone } from "@/utils/phone";
import { mapRouteUrl, telHref } from "@/utils/mapLinks";
import { parseDecimal } from "@/utils/orderMath";
import { describeBoxes, formatKgPlain } from "@/utils/productionView";
import ButtonLink from "../shared/buttons/ButtonLink";
import { getButtonClassName } from "../shared/buttons/buttonStyles";
import StatusChip from "../shared/chips/StatusChip";
import Tag from "../shared/chips/Tag";
import BoxIcon from "../shared/icons/BoxIcon";
import PersonIcon from "../shared/icons/PersonIcon";
import PhoneIcon from "../shared/icons/PhoneIcon";
import PinIcon from "../shared/icons/PinIcon";
import ScanIcon from "../shared/icons/ScanIcon";
import TruckIcon from "../shared/icons/TruckIcon";
import Notification from "../shared/notification/Notification";
import Text from "../shared/texts/Text";
import ProductionCardActions from "./ProductionCardActions";
import ProductionMenu from "./ProductionMenu";
import SettledTag from "./SettledTag";
import type { ProductionActions } from "./productionTypes";
import { withoutMethodName } from "@/utils/delivery";
import { getCardClassName } from "@/components/shared/cards/cardStyles";

interface ProductionCardProps {
  card: ProductionCardData;
  /** Підсвічене «Нове»: цех ще не бачив замовлення, або воно з'явилось під час роботи екрана. */
  highlighted: boolean;
  /** Хрестик «×» у мітці «Нове» (D347): знімає позначку з цього замовлення. */
  onDismissNew?: () => void;
  /** Режим «планшет на стіні»: крупніше, зі змін лише кнопка кроку (D66, D388). */
  wall: boolean;
  /** Цех і старший локації: кнопка «Запаковано». Власник і менеджер лише дивляться. */
  canWork: boolean;
  /** Старший локації: змінити кг і коментар, повернути в роботу. */
  canEdit: boolean;
  /** Показувати локацію (коли черга охоплює кілька локацій). */
  showLocation: boolean;
  actions: ProductionActions;
}

/**
 * Картка замовлення на екрані цеху (D63, ТЗ 6.4), як у прототипі (D325): клієнт, код і номер,
 * «виготовити» крупно з видом льоду, рядки зі значками (як і куди, тара, отримувач), коментар
 * жовтою плашкою, кнопки дзвінка й маршруту, внизу статус і «Запаковано». Цін і сум
 * немає. Нове замовлення має зелену рамку й слово «Нове»; статус завжди підписано словом.
 */
export default function ProductionCard({
  card,
  highlighted,
  onDismissNew,
  wall,
  canWork,
  canEdit,
  showLocation,
  actions,
}: ProductionCardProps) {
  const packed = card.status === "packed";
  // Усі бокси відскановано: велика кнопка зникає, повторний скан лишається в «⋯» (D399).
  const allBoxesIssued = card.boxesIssued >= card.boxesNeeded;
  const toProduce = parseDecimal(card.kgToProduce);
  const sold = parseDecimal(card.kgSold);
  const boxes = describeBoxes(card);
  // Замовлення без льоду (лише бокси на продаж чи азот): великого «Виготовити 0 кг» немає.
  const hasIce = toProduce > 0 || sold > 0 || Boolean(card.iceTypeName);
  // Кілька видів льоду (D269): кожен окремим великим рядком, щоб нічого не загубили.
  const several = card.iceLines.length > 1;
  const method = DELIVERY_METHOD_LABELS[card.deliveryMethod];
  // Самовивіз: місце (склад); доставка: адреса без повтору назви способу.
  const where =
    card.deliveryMethod === "pickup"
      ? card.deliveryPlace
      : withoutMethodName(method, card.deliveryPlace);
  // Нова Пошта: з отримувачем зв'язується вона сама, кнопка дзвінка цеху не потрібна (D399).
  const callHref = card.deliveryMethod === "np" ? null : telHref(card.recipientPhone);
  // Нова Пошта: посилка їде через відділення, маршрут до адреси отримувача не потрібен (D368).
  const routeQuery = card.deliveryMethod === "np" ? null : card.mapQuery;

  // Рядки зі значками, як у прототипі (D325): спосіб і час, куди, тара, отримувач, бокси на продаж.
  const rows: { key: string; icon: ReactNode; content: ReactNode }[] = [
    {
      key: "method",
      icon: card.deliveryMethod === "pickup" ? <PersonIcon /> : <TruckIcon />,
      content: (
        <>
          <span className="font-semibold text-navy">{method}</span>
          {card.timeWindow ? ` · ${card.timeWindow}` : ""}
        </>
      ),
    },
    // Самовивіз без окремого місця дав би той самий підпис двічі.
    ...(where && where !== method ? [{ key: "where", icon: <PinIcon />, content: where }] : []),
    ...(boxes ? [{ key: "boxes", icon: <BoxIcon />, content: boxes }] : []),
    ...(card.boxSales.length > 0
      ? [
          {
            key: "sales",
            icon: <BoxIcon />,
            content: `На продаж: ${card.boxSales.map((sale) => `${sale.name} × ${sale.count}`).join(", ")}`,
          },
        ]
      : []),
    ...card.workshopProducts.map((product) => ({
      key: `product-${product.name}`,
      icon: <BoxIcon />,
      content: `${product.name}: ${parseDecimal(String(product.qty))} ${product.unit}`,
    })),
    ...(card.recipientPhone || card.recipientName
      ? [
          {
            key: "recipient",
            icon: <PersonIcon />,
            content: [
              card.recipientName,
              card.recipientPhone ? formatPhone(card.recipientPhone) : null,
            ]
              .filter(Boolean)
              .join(", "),
          },
        ]
      : []),
  ];
  const outline = cn(getButtonClassName({ variant: "outline", size: "sm" }), "w-full");

  return (
    <li
      className={getCardClassName({
        tone: packed ? "muted" : "default",
        className: cn(
          "flex flex-col",
          wall ? "gap-5 p-6" : "gap-3.5",
          // Нове замовлення: зелена рамка й мітка «Нове», як у прототипі.
          highlighted && "border-green",
        ),
      })}
    >
      <div className="flex flex-col gap-0.5">
        <div className="flex items-start justify-between gap-2">
          <h3 className={cn("min-w-0 break-words text-navy", wall ? "text-wall-title" : "text-h3")}>
            {card.clientName}
          </h3>
          <span className="flex shrink-0 items-center gap-1">
            {highlighted ? (
              <Tag
                variant="green"
                onDismiss={onDismissNew}
                dismissLabel={`Прибрати «Нове»: ${card.clientName}`}
              >
                Нове
              </Tag>
            ) : null}
            {wall ? null : (
              <ProductionMenu
                card={card}
                canWork={canWork}
                canEdit={canEdit}
                showMap
                showScan={allBoxesIssued}
                actions={actions}
              />
            )}
          </span>
        </div>
        <Text as="span" variant="muted">
          {[card.clientCode, `№ ${card.number ?? "—"}`, showLocation ? card.locationName : null]
            .filter(Boolean)
            .join(" · ")}
        </Text>
      </div>

      {several ? (
        <div className="flex flex-col gap-1.5">
          <Text variant="muted">Виготовити, {card.iceLines.length} види льоду</Text>
          <ul className="flex flex-col gap-1.5">
            {card.iceLines.map((line) => (
              <li key={line.iceTypeId} className="flex flex-wrap items-center gap-2">
                <p className={cn("text-navy", wall ? "text-wall" : "text-hero")}>
                  {formatKgPlain(parseDecimal(line.kgToProduce))}
                  <small className="ml-1 text-unit font-semibold text-grey-text">кг</small>
                </p>
                {line.iceTypeName ? <Tag variant="blue">{line.iceTypeName}</Tag> : null}
                {parseDecimal(line.kgSold) !== parseDecimal(line.kgToProduce) ? (
                  <Text as="span" variant="muted">
                    продано {formatKgPlain(parseDecimal(line.kgSold))} кг
                  </Text>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : hasIce ? (
        <div className="flex flex-col gap-0.5">
          <Text variant="muted">Виготовити</Text>
          <div className="flex flex-wrap items-center gap-2">
            <p className={cn("text-navy", wall ? "text-wall" : "text-hero")}>
              {formatKgPlain(toProduce)}
              <small className="ml-1 text-unit font-semibold text-grey-text">кг</small>
            </p>
            {card.iceTypeName ? <Tag variant="blue">{card.iceTypeName}</Tag> : null}
          </div>
          {sold !== toProduce ? (
            <Text variant="muted">Продано {formatKgPlain(sold)} кг</Text>
          ) : null}
        </div>
      ) : null}

      <ul className="flex flex-col gap-2 border-t border-grey-border pt-3.5">
        {rows.map((row) => (
          <li
            key={row.key}
            className={cn(
              "flex items-start gap-2.5 text-grey-text",
              wall ? "text-lead" : "text-body",
            )}
          >
            <span className="mt-0.5 shrink-0 text-grey-muted *:size-4.5">{row.icon}</span>
            <span className="min-w-0 break-words">{row.content}</span>
          </li>
        ))}
      </ul>

      {card.comment ? (
        <Notification variant="warning" title="Коментар" live={false}>
          {card.comment}
        </Notification>
      ) : null}

      {card.boxesNeeded > 0 ? (
        <div className="flex flex-col gap-2">
          <Text variant="label">
            Бокси: {card.boxesIssued} з {card.boxesNeeded}
          </Text>
          {!wall && canWork && !packed && !allBoxesIssued ? (
            <ButtonLink
              href={`/scan?order=${card.id}`}
              variant="outline"
              size="sm"
              fullWidth
              icon={<ScanIcon className="size-4" />}
            >
              Сканувати бокси
            </ButtonLink>
          ) : null}
        </div>
      ) : null}

      {!wall && (callHref || routeQuery) ? (
        // Дві кнопки порівну на всю ширину, як у прототипі; у вузькій картці друга переходить на
        // новий рядок, а не вилазить за край. «Карта» в меню «⋯» (D343).
        <div className="flex flex-wrap gap-2 *:flex-1">
          {callHref ? (
            <a href={callHref} className={outline}>
              <PhoneIcon className="size-4" />
              Подзвонити
            </a>
          ) : null}
          {routeQuery ? (
            <a href={mapRouteUrl(routeQuery)} className={outline}>
              <TruckIcon className="size-4" />
              Маршрут
            </a>
          ) : null}
        </div>
      ) : null}

      {/* Статус і дії внизу картки, як у прототипі; картки в ряду вирівняні по низу. */}
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1">
        <StatusChip status={card.status} />
        <SettledTag settled={card.settled} />
      </div>

      {canWork ? (
        <ProductionCardActions card={card} canEdit={canEdit} action={actions.transition} />
      ) : null}
    </li>
  );
}
