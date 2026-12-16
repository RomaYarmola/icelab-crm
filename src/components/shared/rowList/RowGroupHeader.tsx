import { ReactNode } from "react";

interface RowGroupHeaderProps {
  title: ReactNode;
  /** Праворуч від назви сірим: кількість, підсумок. */
  summary?: ReactNode;
}

/**
 * Заголовок групи всередині `RowList` (D319), як `.lgrp` у прототипі: у вигляді «список» смуга
 * кольору `ice` між рядками, у вигляді «картки» заголовок на всю ширину сітки.
 */
export default function RowGroupHeader({ title, summary }: RowGroupHeaderProps) {
  return (
    <li className="col-span-full flex items-baseline gap-2.5 px-1 pt-2 md:group-data-[view=list]/rows:h-11 md:group-data-[view=list]/rows:items-center md:group-data-[view=list]/rows:bg-ice md:group-data-[view=list]/rows:px-5 md:group-data-[view=list]/rows:pt-0">
      <h3 className="text-h3 text-navy">{title}</h3>
      {summary ? <span className="text-caption text-grey-muted">{summary}</span> : null}
    </li>
  );
}
