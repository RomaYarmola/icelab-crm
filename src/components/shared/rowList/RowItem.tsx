import Link from "next/link";
import { ReactNode } from "react";
import { cn } from "@/utils/cn";
import Avatar from "../avatar/Avatar";
import { getCardClassName } from "../cards/cardStyles";

interface RowItemProps {
  /** Прапорець вибору ліворуч (вище за посилання рядка, натискається окремо). */
  control?: ReactNode;
  /** Кружечок ліворуч: перша літера імені чи значок. */
  avatar?: ReactNode;
  /** Замість кружечка: велике число ліворуч («120 кг» у цеху). */
  lead?: ReactNode;
  title: ReactNode;
  /** Код поруч із назвою дрібним сірим («АА12», «це ви»). */
  code?: ReactNode;
  /** Мітки чи кнопка одразу після назви («Перейменувати» в довідниках, D337), вище за посилання. */
  titleAside?: ReactNode;
  /** Рядки під назвою: дрібний сірий текст. */
  lines?: ReactNode[];
  /** Сума чи кількість праворуч (у картці внизу ліворуч) і підпис під нею. */
  end?: { value: ReactNode; caption?: ReactNode };
  /** Плашки й дії праворуч (у картці внизу під лінією). */
  side?: ReactNode;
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
  avatar,
  lead,
  title,
  code,
  titleAside,
  lines = [],
  end,
  side,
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
      {control ? <span className="relative z-10 flex shrink-0 self-center">{control}</span> : null}
      {lead ? <span className="shrink-0 text-h3 tabular-nums">{lead}</span> : null}
      {avatar ? <Avatar>{avatar}</Avatar> : null}
      <div className="flex min-w-0 flex-1 basis-40 flex-col gap-0.5">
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
        {lines.map((line, index) => (
          <p
            key={index}
            className="text-caption break-words text-grey-text md:group-data-[view=list]/rows:truncate"
          >
            {line}
          </p>
        ))}
      </div>
      {end || side ? (
        <div
          className={cn(
            "relative z-10 flex basis-full flex-wrap items-center justify-between gap-2 border-t border-grey-border pt-3",
            "md:group-data-[view=list]/rows:basis-auto md:group-data-[view=list]/rows:flex-nowrap",
            "md:group-data-[view=list]/rows:border-0 md:group-data-[view=list]/rows:pt-0",
            "md:group-data-[view=list]/rows:shrink-0",
          )}
        >
          {end ? (
            <span className="flex flex-col md:group-data-[view=list]/rows:order-first md:group-data-[view=list]/rows:items-end">
              <span className="text-lead font-bold whitespace-nowrap text-navy tabular-nums">
                {end.value}
              </span>
              {end.caption ? (
                <span className="text-small text-grey-muted">{end.caption}</span>
              ) : null}
            </span>
          ) : null}
          {side ? <div className="flex flex-wrap items-center gap-2">{side}</div> : null}
        </div>
      ) : null}
      {below ? <div className="relative z-10 basis-full">{below}</div> : null}
    </li>
  );
}
