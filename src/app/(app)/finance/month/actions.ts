"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db/client";
import { requireUser } from "@/server/auth";
import { closeMonth, reopenMonth, setCommissionRate, setUsdRate } from "@/server/finance/month";
import type { AppUser } from "@/server/guards";
import { readText, runFormAction } from "@/server/form-state";
import type { FormState } from "@/utils/formState";

/** Дії екрана «Фінрезультат → Місяць» (B15). Права й значення перевіряють функції `server/finance`. */

async function run(
  success: string,
  values: Record<string, string>,
  task: (actor: AppUser) => Promise<void>,
): Promise<FormState> {
  const actor = await requireUser();
  return runFormAction(
    async () => {
      await task(actor);
      revalidatePath("/finance", "layout");
    },
    { success, values },
  );
}

export async function setUsdRateAction(_previous: FormState, formData: FormData) {
  const values = { usdRate: readText(formData, "usdRate") };
  return run("Курс збережено.", values, (actor) =>
    setUsdRate(getDb(), actor, { month: readText(formData, "month"), ...values }),
  );
}

export async function setCommissionRateAction(_previous: FormState, formData: FormData) {
  const values = { ratePerKg: readText(formData, "ratePerKg") };
  return run("Ставку збережено.", values, (actor) =>
    setCommissionRate(getDb(), actor, {
      month: readText(formData, "month"),
      profileId: readText(formData, "profileId"),
      ...values,
    }),
  );
}

export async function closeMonthAction(_previous: FormState, formData: FormData) {
  return run("Місяць закрито.", {}, (actor) =>
    closeMonth(getDb(), actor, { month: readText(formData, "month") }),
  );
}

export async function reopenMonthAction(_previous: FormState, formData: FormData) {
  return run("Місяць відкрито.", {}, (actor) =>
    reopenMonth(getDb(), actor, { month: readText(formData, "month") }),
  );
}
