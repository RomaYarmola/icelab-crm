import type { Metadata } from "next";
import {
  addCategoryAction,
  setFixedAmountAction,
  updateCategoryAction,
} from "@/app/(app)/finance/expenses/actions";
import FixedExpensesContent from "@/components/financePage/FixedExpensesContent";
import { getDb } from "@/db/client";
import { requireUser } from "@/server/auth";
import { getFixedPage } from "@/server/finance/expenses";

export const metadata: Metadata = { title: "Фінрезультат" };

/** «Фінрезультат → Постійні витрати» (D373): суми, що діють щомісяця, і історія їхніх змін. */
export default async function FixedExpensesPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const user = await requireUser();
  const { month } = await searchParams;
  const data = await getFixedPage(getDb(), user, { month });

  return (
    <FixedExpensesContent
      data={data}
      actions={{
        setAmount: setFixedAmountAction,
        addCategory: addCategoryAction,
        updateCategory: updateCategoryAction,
      }}
    />
  );
}
