import type { NavItemId } from "@/constants/navigation";
import type { AnyPgDatabase } from "@/db/types";
import { todayIso } from "@/utils/isoDate";
import type { AppUser } from "./guards";
import { countQueue } from "./payment-views";
import { can } from "./permissions";
import { countProductionQueue } from "./production";

/** Числа біля пунктів бічного меню (D342): лише ті розділи, де вони є в прототипі. */
export type NavCounts = Partial<Record<NavItemId, number>>;

/**
 * Лічильники бічного меню, як у прототипі: «Виробництво» (замовлення дня в черзі цеху) і «Оплати»
 * (нерозпізнані платежі). Рахуємо лише для розділів, які роль бачить. Це підказка в меню, тож
 * помилка бази не валить сторінку: тоді лічильника просто немає.
 */
export async function loadNavCounts(
  db: AnyPgDatabase,
  user: AppUser,
  locationId: string | null,
): Promise<NavCounts> {
  const counts: NavCounts = {};
  try {
    const [production, payments] = await Promise.all([
      can(user, "production_screen", "read")
        ? countProductionQueue(db, user, { date: todayIso(), locationId })
        : null,
      can(user, "bank_payments", "read") ? countQueue(db, user) : null,
    ]);
    if (production) counts.production = production;
    if (payments) counts.payments = payments;
  } catch (error) {
    console.error("Лічильники меню не прочитались", error);
  }
  return counts;
}
