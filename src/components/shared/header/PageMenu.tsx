import { ReactNode } from "react";
import SlotPortal from "../slot/SlotPortal";

/** Місце у вікні «⋯» шапки на телефоні, куди сторінки кладуть другорядні дії (див. `HeaderMenu`). */
export const PAGE_MENU_ID = "page-menu";

/**
 * Другорядні дії сторінки на телефоні (D340), як `mobileMenu` у прототипі: «Що означають статуси»,
 * «Експорт у Excel». На ширшому екрані ті самі дії стоять значками в шапці (`PageActions`).
 */
export default function PageMenu({ children }: { children: ReactNode }) {
  return <SlotPortal id={PAGE_MENU_ID}>{children}</SlotPortal>;
}
