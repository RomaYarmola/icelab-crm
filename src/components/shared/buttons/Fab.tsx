import Link from "next/link";
import { ReactNode } from "react";
import PlusIcon from "../icons/PlusIcon";

interface FabProps {
  href: string;
  /** Що робить кнопка: «Нове замовлення», «Сканер». Читає екранна читалка й підказка. */
  label: string;
  /** Значок замість «+». */
  icon?: ReactNode;
}

/**
 * Кругла кнопка головної дії екрана на телефоні (D320), як `.fab` у прототипі: справа над нижньою
 * панеллю. Від md прихована: там та сама дія стоїть кнопкою вгорі екрана.
 */
export default function Fab({ href, label, icon }: FabProps) {
  return (
    <Link
      href={href}
      aria-label={label}
      title={label}
      className="fixed right-4 bottom-[calc(5.75rem+env(safe-area-inset-bottom))] z-20 grid size-14 place-items-center rounded-full bg-gradient-button text-white shadow-floating transition active:scale-[96%] md:hidden *:size-6"
    >
      {icon ?? <PlusIcon />}
    </Link>
  );
}
