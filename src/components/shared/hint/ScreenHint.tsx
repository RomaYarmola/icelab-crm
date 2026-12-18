import { type ScreenHintData, visibleHintItems } from "@/constants/hints";
import Disclosure from "../disclosure/Disclosure";
import PageActions from "../header/PageActions";
import PageMenu from "../header/PageMenu";
import HelpIcon from "../icons/HelpIcon";
import InfoIcon from "../icons/InfoIcon";
import ModalButton from "../modal/ModalButton";

interface ScreenHintProps {
  hint: ScreenHintData;
  /** Що користувач може на цьому екрані: від цього залежить, які пункти показуємо. */
  access?: { work?: boolean; edit?: boolean; wall?: boolean };
  /**
   * `header`: значок «?» у шапці сторінки, що відкриває пункти у вікні (D323), як у прототипі.
   * `inline`: розкривний рядок на сторінці (у вікнах і там, де шапки немає).
   */
  placement?: "header" | "inline";
  className?: string;
}

/**
 * Коротка підказка екрана (B8, ТЗ §12): кнопка «Що означають статуси» розкриває кілька пунктів
 * «поняття: що це». Згорнута, щоб не займати місце там, де все й так зрозуміло. Тексти в
 * `src/constants/hints.ts`. На сторінках (D323) це значок «?» у шапці, що відкриває ті самі пункти у вікні.
 */
export default function ScreenHint({
  hint,
  access,
  placement = "inline",
  className,
}: ScreenHintProps) {
  const items = visibleHintItems(hint, access);
  const list = (
    <dl className="flex flex-col gap-3 rounded-card bg-blue-soft px-4 py-3.5">
      {items.map((item) => (
        <div key={item.term} className="flex flex-col gap-0.5">
          <dt className="text-body font-semibold text-navy">{item.term}</dt>
          <dd className="text-body leading-snug text-grey-text">{item.text}</dd>
        </div>
      ))}
    </dl>
  );
  if (placement === "header") {
    // На телефоні той самий пункт у вікні «⋯» шапки (D340), на ширшому екрані значок «?».
    return (
      <>
        <PageActions>
          <ModalButton
            label={hint.title}
            title={hint.title}
            trigger="icon"
            icon={<HelpIcon className="size-5" />}
            className="order-1 hidden md:inline-flex"
          >
            {list}
          </ModalButton>
        </PageActions>
        <PageMenu>
          <ModalButton
            label={hint.title}
            title={hint.title}
            icon={<HelpIcon className="size-5" />}
            fullWidth
          >
            {list}
          </ModalButton>
        </PageMenu>
      </>
    );
  }
  return (
    <Disclosure
      className={className}
      summary={
        <span className="inline-flex items-center gap-2">
          <InfoIcon className="size-5 shrink-0 text-blue" />
          {hint.title}
        </span>
      }
    >
      {list}
    </Disclosure>
  );
}
