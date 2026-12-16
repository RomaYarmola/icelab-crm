import { ReactNode } from "react";
import SlotPortal from "../slot/SlotPortal";

/** Місце в шапці, куди сторінки кладуть свої дії (див. `Header`). */
export const PAGE_ACTIONS_ID = "page-actions";

/**
 * Дії сторінки в шапці праворуч від назви (D323), як у прототипі: «+ Нове замовлення», «?»,
 * «Завантажити». Шапку малює спільна оболонка, тож сторінка передає кнопки сюди, а вони
 * з'являються в шапці.
 */
export default function PageActions({ children }: { children: ReactNode }) {
  return <SlotPortal id={PAGE_ACTIONS_ID}>{children}</SlotPortal>;
}
