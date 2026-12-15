import { z } from "zod";
import type { OrderStatus } from "@/constants/constants";
import type { AnyPgDatabase } from "@/db/types";
import { reportError } from "./error-log";
import { parseInput, ValidationError } from "./errors";
import { ForbiddenError, type AppUser } from "./guards";
import { BULK_TARGETS } from "./order-rules";
import { transitionOrder } from "./order-status";

/**
 * Групова зміна статусу (D299): кілька замовлень зі списку переходять на один крок вперед. Кожне
 * замовлення йде звичайним `transitionOrder` у власній транзакції: ті самі правила ролей, локації
 * й перевірки (спосіб оплати, ціна, склад), що на картці. Помилка одного замовлення не зупиняє
 * решту, як і при створенні накладних «для обраних» (ТЗ 7.5).
 */

/** Скільки замовлень можна змінити за раз: список підвантажується по 30, тож це кілька екранів. */
export const BULK_MAX = 50;

const ids = z
  .array(z.uuid("Некоректний ідентифікатор замовлення."))
  .min(1, "Оберіть хоча б одне замовлення.")
  .max(BULK_MAX, `За раз можна змінити не більше ${BULK_MAX} замовлень.`);

const target = z.enum(
  BULK_TARGETS,
  "Групою можна лише підтвердити, передати у виробництво, позначити запакованим чи відправленим.",
);

export type BulkTransitionResult = {
  done: { id: string; status: OrderStatus }[];
  failed: { id: string; message: string }[];
};

export async function transitionOrders(
  db: AnyPgDatabase,
  actor: AppUser,
  input: { ids: readonly string[]; to: string },
): Promise<BulkTransitionResult> {
  const orderIds = [...new Set(parseInput(ids, input.ids))];
  const to = parseInput(target, input.to);

  const result: BulkTransitionResult = { done: [], failed: [] };
  for (const id of orderIds) {
    try {
      const { status } = await transitionOrder(db, actor, id, to);
      result.done.push({ id, status });
    } catch (error) {
      if (error instanceof ValidationError || error instanceof ForbiddenError) {
        result.failed.push({ id, message: error.message });
      } else {
        // Непередбачена помилка одного замовлення теж не губить результат решти.
        await reportError({ source: "form_action", error });
        result.failed.push({ id, message: "Не вдалося змінити статус. Спробуйте ще раз." });
      }
    }
  }
  return result;
}
