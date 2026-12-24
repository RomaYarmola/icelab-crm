import type { Metadata } from "next";
import {
  addCategoryAction,
  addExpenseAction,
  deleteCategoryAction,
  deleteExpenseAction,
  updateCategoryAction,
  updateExpenseAction,
} from "@/app/(app)/finance/expenses/actions";
import VariableExpensesContent from "@/components/financePage/VariableExpensesContent";
import { getDb } from "@/db/client";
import { requireUser } from "@/server/auth";
import { getVariablePage } from "@/server/finance/expenses";

export const metadata: Metadata = { title: "Фінрезультат" };

/** «Фінрезультат → Змінні витрати» (D373): записи місяця з датою й коментарем. */
export default async function VariableExpensesPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const user = await requireUser();
  const { month } = await searchParams;
  const data = await getVariablePage(getDb(), user, { month });

  return (
    <VariableExpensesContent
      data={data}
      actions={{
        add: addExpenseAction,
        update: updateExpenseAction,
        remove: deleteExpenseAction,
        addCategory: addCategoryAction,
        updateCategory: updateCategoryAction,
        deleteCategory: deleteCategoryAction,
      }}
    />
  );
}
