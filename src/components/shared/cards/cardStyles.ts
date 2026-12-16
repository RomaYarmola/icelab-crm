import { cn } from "@/utils/cn";

export type CardTone = "default" | "muted" | "selected";

interface CardClassNameOptions {
  /** Картка клікабельна (посилання, вибір): при наведенні синя рамка й тінь. */
  interactive?: boolean;
  /**
   * `default`: біла з тонкою рамкою; `muted`: приглушена, коли справу зроблено (запаковане
   * замовлення); `selected`: обрана в списку з прапорцями.
   */
  tone?: CardTone;
  className?: string;
}

const tones: Record<CardTone, string> = {
  default: "border-grey-border bg-white",
  muted: "border-grey-border bg-grey-light",
  selected: "border-blue bg-white",
};

/*
  Єдиний вигляд картки (D311, D316, як `.list.as-cards .lrow` у прототипі): закруглення 20 px, тонка
  рамка, відступи 16 × 18 px. Ним користуються `Card` і посилання чи підписи у вигляді картки, які
  не можуть бути `Card` (Link, label). Розкладку всередині (flex, gap) додає сторінка.
*/
export function getCardClassName({
  interactive = false,
  tone = "default",
  className,
}: CardClassNameOptions = {}) {
  return cn(
    "min-w-0 rounded-card border px-4.5 py-4",
    tones[tone],
    interactive && "cursor-pointer transition hover:border-blue-light hover:shadow-card-hover",
    className,
  );
}
