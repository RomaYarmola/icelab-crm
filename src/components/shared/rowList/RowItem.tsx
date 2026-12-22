import Link from "next/link";
import { ReactNode } from "react";
import { cn } from "@/utils/cn";
import Avatar, { type AvatarTone } from "../avatar/Avatar";
import { getCardClassName } from "../cards/cardStyles";

interface RowItemProps {
  /** Прапорець вибору ліворуч (вище за посилання рядка, натискається окремо). */
  control?: ReactNode;
  /** `control` лише в рядку списку; у картці його кладуть у `side` (стрілки довідника, D349). */
  isControlListOnly?: boolean;
  /** Кружечок ліворуч: перша літера імені чи значок. */
  avatar?: ReactNode;
  /** Колір кружечка: темний у власника, як у прототипі. Типово блакитний. */
  avatarTone?: AvatarTone;
  /** Замість кружечка: велике число ліворуч («120 кг» у цеху). */
  lead?: ReactNode;
  title: ReactNode;
  /** Код поруч із назвою дрібним сірим («АА12», «це ви»). */
  code?: ReactNode;
  /** Мітки чи кнопка одразу після назви («Перейменувати» в довідниках, D337), вище за посилання. */
  titleAside?: ReactNode;
  /** Рядки під назвою: дрібний сірий текст. */
  lines?: ReactNode[];
  /**
   * Велике число під назвою лише в картці («12 ₴/кг 16 мм» у клієнта, D349), як `.c-kg` у
   * прототипі. У рядку списку його немає: там те саме стоїть праворуч у `end`.
   */
  headline?: ReactNode;
  /** Сума чи кількість праворуч (у картці внизу ліворуч) і підпис під нею. */
  end?: { value: ReactNode; caption?: ReactNode };
  /** `end` лише в рядку списку; у картці його заступає `headline`, а плашки займають рядок. */
  isEndListOnly?: boolean;
  /** Плашки праворуч (у картці внизу під лінією праворуч, сума ліворуч). */
  side?: ReactNode;
  /**
   * Головна дія рядка («Зіставити», «Прийняти оплату», «Запаковано»): у рядку списку праворуч після
   * плашок, у картці на всю ширину під сумою й плашками (D343), як у прототипі. Дві кнопки ділять
   * ширину порівну.
   */
  action?: ReactNode;
  /** Кнопка «⋯» з рідкісними діями (`RowMenu`): у картці в правому верхньому куті, у рядку остання. */
  menu?: ReactNode;
  /** Що розкривається під рядком на всю ширину: поля запису, форма. */
  below?: ReactNode;
  /** Рядок веде на картку: назва стає посиланням, клікабельний увесь рядок. */
  href?: string;
  /** Вимкнений запис: блідіший. */
  isMuted?: boolean;
  /** Обраний у режимі вибору: синя рамка (картка) чи блакитне тло (рядок). */
  isPicked?: boolean;
  /** Якір рядка (`#order-…`): на нього ведуть посилання з інших екранів. */
  id?: string;
  className?: string;
}

/**
 * Рядок `RowList` (D318), як `.lrow` у прототипі: кружечок, назва з кодом, рядки під нею, сума й
 * дії праворуч. Той самий рядок у вигляді «картки» складається в картку: дії йдуть униз під лінію.
 */
export default function RowItem({
  control,
  isControlListOnly = false,
  avatar,
  avatarTone,
  lead,
  title,
  code,
  titleAside,
  lines = [],
  headline,
  end,
  isEndListOnly = false,
  side,
  action,
  menu,
  below,
  href,
  isMuted = false,
  isPicked = false,
  id,
  className,
}: RowItemProps) {
  const titleText = (
    <>
      {title}
      {code ? <span className="ml-2 text-small font-semibold text-grey-muted">{code}</span> : null}
    </>
  );

  return (
    <li
      id={id}
      className={getCardClassName({
        interactive: Boolean(href),
        tone: isPicked ? "selected" : "default",
        className: cn(
          "relative flex scroll-mt-24 flex-wrap items-start gap-x-3.5 gap-y-3",
          // Вигляд «список»: рядок без власної рамки, висотою від 64 px.
          "md:group-data-[view=list]/rows:min-h-16 md:group-data-[view=list]/rows:items-center",
          "md:group-data-[view=list]/rows:rounded-none md:group-data-[view=list]/rows:border-0",
          "md:group-data-[view=list]/rows:px-5 md:group-data-[view=list]/rows:py-2.5",
          "md:group-data-[view=list]/rows:hover:shadow-none",
          href && "md:group-data-[view=list]/rows:hover:bg-ice",
          isPicked && "md:group-data-[view=list]/rows:bg-blue-soft",
          isMuted && "opacity-60",
          className,
        ),
      })}
    >
      {/* Прапорець, дії й розкривне вище за розтягнуте посилання рядка: натискаються окремо. */}
      {control ? (
        <span
          className={cn(
            "relative z-10 flex shrink-0 self-center",
            isControlListOnly && "hidden md:group-data-[view=list]/rows:flex",
          )}
        >
          {control}
        </span>
      ) : null}
      {lead ? <span className="shrink-0 text-h3 tabular-nums">{lead}</span> : null}
      {avatar ? <Avatar tone={avatarTone}>{avatar}</Avatar> : null}
      <div
        className={cn(
          "flex min-w-0 flex-1 basis-40 flex-col gap-0.5",
          // Місце під «⋯» у правому верхньому куті картки.
          menu && "pr-8 md:group-data-[view=list]/rows:pr-0",
        )}
      >
        {titleAside ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="font-semibold break-words text-navy md:group-data-[view=list]/rows:truncate">
              {href ? (
                // Посилання розтягнуте на весь рядок: клікабельне все, з клавіатури один Tab.
                <Link
                  href={href}
                  className="after:absolute after:inset-0 after:rounded-[inherit] focus-visible:outline-none focus-visible:after:shadow-focus"
                >
                  {titleText}
                </Link>
              ) : (
                titleText
              )}
            </p>
            <span className="relative z-10 flex flex-wrap items-center gap-2">{titleAside}</span>
          </div>
        ) : (
          <p className="font-semibold break-words text-navy md:group-data-[view=list]/rows:truncate">
            {href ? (
              // Посилання розтягнуте на весь рядок: клікабельне все, з клавіатури один Tab.
              <Link
                href={href}
                className="after:absolute after:inset-0 after:rounded-[inherit] focus-visible:outline-none focus-visible:after:shadow-focus"
              >
                {titleText}
              </Link>
            ) : (
              titleText
            )}
          </p>
        )}
        {headline ? (
          <div className="mt-1 mb-0.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-1 md:group-data-[view=list]/rows:hidden">
            {headline}
          </div>
        ) : null}
        {lines.map((line, index) => (
          <p
            key={index}
            className="text-caption break-words text-grey-text md:group-data-[view=list]/rows:truncate"
          >
            {line}
          </p>
        ))}
      </div>
      {end || side || action ? (
        <div
          className={cn(
            "relative z-10 flex basis-full flex-wrap items-center justify-between gap-2 border-t border-grey-border pt-3",
            "md:group-data-[view=list]/rows:basis-auto md:group-data-[view=list]/rows:flex-nowrap",
            "md:group-data-[view=list]/rows:border-0 md:group-data-[view=list]/rows:pt-0",
            "md:group-data-[view=list]/rows:shrink-0",
          )}
        >
          {end ? (
            <span
              className={cn(
                "flex flex-col md:group-data-[view=list]/rows:order-first md:group-data-[view=list]/rows:items-end",
                // Лише в рядку: остання колонка праворуч, після плашок (ціна за кг у клієнта).
                isEndListOnly &&
                  "hidden md:group-data-[view=list]/rows:order-last md:group-data-[view=list]/rows:flex md:group-data-[view=list]/rows:min-w-24",
              )}
            >
              <span className="text-lead font-bold whitespace-nowrap text-navy tabular-nums">
                {end.value}
              </span>
              {end.caption ? (
                <span className="text-small text-grey-muted">{end.caption}</span>
              ) : null}
            </span>
          ) : null}
          {side ? (
            <div
              className={cn(
                "flex flex-wrap items-center gap-2",
                // Картка без суми внизу: плашки на весь рядок, тож `ml-auto` відсуває праворуч.
                (!end || isEndListOnly) && "flex-1 md:group-data-[view=list]/rows:flex-none",
              )}
            >
              {side}
            </div>
          ) : null}
          {action ? (
            <div
              className={cn(
                // Картка: кнопки на всю ширину, висотою 44 px, порівну.
                "flex basis-full gap-2 *:min-h-11 *:flex-1 *:justify-center",
                "md:group-data-[view=list]/rows:basis-auto md:group-data-[view=list]/rows:*:min-h-0",
                "md:group-data-[view=list]/rows:*:flex-none",
              )}
            >
              {action}
            </div>
          ) : null}
        </div>
      ) : null}
      {menu ? (
        <span
          className={cn(
            "absolute top-3 right-3 z-10 flex",
            "md:group-data-[view=list]/rows:static md:group-data-[view=list]/rows:shrink-0",
            "md:group-data-[view=list]/rows:self-center",
          )}
        >
          {menu}
        </span>
      ) : null}
      {below ? <div className="relative z-10 basis-full">{below}</div> : null}
    </li>
  );
}
