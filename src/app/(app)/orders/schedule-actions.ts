"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db/client";
import { requireUser } from "@/server/auth";
import { readOptionalText, readText, runFormAction } from "@/server/form-state";
import type { AppUser } from "@/server/guards";
import {
  applyToFollowing,
  changeScheduleDays,
  createSchedule,
  createSchedulesFromWeek,
  deleteSchedule,
  setSchedulePaused,
} from "@/server/order-schedules";
import type { FormState } from "@/utils/formState";

/** Дії графіків повторюваних замовлень (D292): права й правила перевіряє сервер. */

/** Графік міняє список замовлень, картки й виробництво на майбутні дні. */
function refresh() {
  revalidatePath("/orders", "layout");
  revalidatePath("/production", "layout");
  revalidatePath("/clients", "layout");
}

function readDays(formData: FormData) {
  return {
    weekdays: formData.getAll("weekdays").map(Number),
    untilDate: readOptionalText(formData, "untilDate"),
  };
}

async function run(
  formData: FormData,
  success: string,
  task: (actor: AppUser, id: string) => Promise<unknown>,
): Promise<FormState> {
  const actor = await requireUser();
  return runFormAction(
    async () => {
      await task(actor, readText(formData, "id"));
      refresh();
    },
    {
      success,
      // Вибрані дні лишаються у формі після помилки.
      values: {
        weekdays: formData.getAll("weekdays").join(","),
        untilDate: readText(formData, "untilDate"),
      },
    },
  );
}

export async function createScheduleAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  return run(formData, "Повтор увімкнено: замовлення на місяць наперед створено.", (actor, id) =>
    createSchedule(getDb(), actor, id, readDays(formData)),
  );
}

export async function changeScheduleDaysAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  return run(formData, "Дні графіка змінено.", (actor, id) =>
    changeScheduleDays(getDb(), actor, id, readDays(formData)),
  );
}

export async function setSchedulePausedAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const paused = readText(formData, "paused") === "1";
  return run(formData, paused ? "Графік на паузі." : "Графік відновлено.", (actor, id) =>
    setSchedulePaused(getDb(), actor, id, paused),
  );
}

export async function deleteScheduleAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  return run(formData, "Повтор припинено.", (actor, id) => deleteSchedule(getDb(), actor, id));
}

export async function applyToFollowingAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  return run(formData, "Наступні замовлення оновлено.", (actor, id) =>
    applyToFollowing(getDb(), actor, id),
  );
}

export async function createSchedulesFromWeekAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const orderIds = formData.getAll("orders").map(String);
  return run(formData, "Повтор увімкнено: замовлення на місяць наперед створено.", (actor, id) =>
    createSchedulesFromWeek(getDb(), actor, id, orderIds),
  );
}
