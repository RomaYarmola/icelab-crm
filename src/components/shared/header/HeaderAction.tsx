import { ReactNode } from "react";
import type { ButtonVariant } from "../buttons/buttonStyles";
import ButtonLink from "../buttons/ButtonLink";
import PlusIcon from "../icons/PlusIcon";
import PageActions from "./PageActions";

interface HeaderActionProps {
  href: string;
  children: string;
  variant?: ButtonVariant;
  /** Значок перед підписом; за замовчуванням «+» (нове замовлення, клієнт, користувач). */
  icon?: ReactNode;
}

/**
 * Головна дія сторінки в шапці праворуч (D323), як «+ Нове замовлення» у прототипі. На телефоні
 * схована: там ту саму дію відкриває кругла кнопка `Fab` над нижньою панеллю.
 */
export default function HeaderAction({
  href,
  children,
  variant = "fill",
  icon,
}: HeaderActionProps) {
  return (
    <PageActions>
      <ButtonLink
        href={href}
        variant={variant}
        icon={icon ?? <PlusIcon className="size-5" />}
        className="order-last hidden md:inline-flex"
      >
        {children}
      </ButtonLink>
    </PageActions>
  );
}
