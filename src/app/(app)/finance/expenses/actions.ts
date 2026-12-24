"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db/client";
import { requireUser } from "@/server/auth";
import {
  addCategory,
  addExpense,
  deleteCategory,
  deleteExpense,
  deleteFixedAmount,
  setFixedAmounts,
  updateCategory,
  updateExpense,
} from "@/server/finance/expenses";
import { readFlag, readText, runFormAction } from "@/server/form-state";
import type { AppUser } from "@/server/guards";
import type { FormState } from "@/utils/formState";
import { parseDecimal } from "@/utils/orderMath";

/** Дії екранів «Змінні витрати» й «Постійні витрати» (D373). Права перевіряє `server/finance`. */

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

const readExpense = (formData: FormData) => ({
  spentOn: readText(formData, "spentOn"),
  categoryId: readText(formData, "categoryId"),
  locationId: readText(formData, "locationId"),
  amount: readText(formData, "amount"),
  note: readText(formData, "note"),
});

export async function addExpenseAction(_previous: FormState, formData: FormData) {
  const values = readExpense(formData);
  return run("Запис додано.", values, (actor) =>
    addExpense(getDb(), actor, { ...values, locationId: values.locationId || null }),
  );
}

export async function updateExpenseAction(_previous: FormState, formData: FormData) {
  const values = readExpense(formData);
  return run("Запис збережено.", values, (actor) =>
    updateExpense(getDb(), actor, readText(formData, "id"), {
      ...values,
      locationId: values.locationId || null,
    }),
  );
}

export async function deleteExpenseAction(_previous: FormState, formData: FormData) {
  return run("Запис видалено.", {}, (actor) =>
    deleteExpense(getDb(), actor, readText(formData, "id")),
  );
}

/** Поля `amount:<місто>` із сумою й `was:<місто>` з тією, що була: зберігаємо лише змінені. */
export async function setFixedAmountsAction(_previous: FormState, formData: FormData) {
  const values = { month: readText(formData, "month"), reason: readText(formData, "reason") };
  const same = (a: string, b: string) =>
    a.trim() === b.trim() || (a.trim() !== "" && parseDecimal(a) === parseDecimal(b));
  const changes = [...formData.keys()]
    .filter((key) => key.startsWith("amount:"))
    .map((key) => ({ place: key.slice("amount:".length), amount: readText(formData, key) }))
    .filter(({ place, amount }) => !same(amount, readText(formData, `was:${place}`)))
    .map(({ place, amount }) => ({ locationId: place === "common" ? null : place, amount }));
  return run("Суми збережено.", values, (actor) =>
    setFixedAmounts(getDb(), actor, {
      ...values,
      categoryId: readText(formData, "categoryId"),
      changes,
    }),
  );
}

export async function deleteFixedAmountAction(_previous: FormState, formData: FormData) {
  return run("Суму видалено.", {}, (actor) =>
    deleteFixedAmount(getDb(), actor, readText(formData, "id")),
  );
}

export async function addCategoryAction(_previous: FormState, formData: FormData) {
  const values = { name: readText(formData, "name"), kind: readText(formData, "kind") };
  return run("Статтю додано.", values, (actor) =>
    addCategory(getDb(), actor, {
      name: values.name,
      kind: values.kind as "expense" | "income",
      isFixed: readText(formData, "isFixed") === "1",
    }),
  );
}

export async function updateCategoryAction(_previous: FormState, formData: FormData) {
  const values = { name: readText(formData, "name") };
  return run("Статтю збережено.", values, (actor) =>
    updateCategory(getDb(), actor, {
      ...values,
      id: readText(formData, "id"),
      isFixed: readFlag(formData, "isFixed"),
      isActive: readFlag(formData, "isActive"),
    }),
  );
}

export async function deleteCategoryAction(_previous: FormState, formData: FormData) {
  return run("Статтю видалено.", {}, (actor) =>
    deleteCategory(getDb(), actor, readText(formData, "id")),
  );
}
