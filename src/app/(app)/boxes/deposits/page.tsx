import type { Metadata } from "next";
import { redirect } from "next/navigation";
import BoxDepositsContent from "@/components/boxesPage/BoxDepositsContent";
import { getDb } from "@/db/client";
import { listOpenDeposits } from "@/server/deposits";
import { requirePageUser } from "@/server/page-access";
import { can } from "@/server/permissions";

export const metadata: Metadata = { title: "Застави за бокси" };

/** Застави за орендовані бокси, які ще в нас (D365): ролі, що бачать суми замовлень. */
export default async function BoxDepositsPage() {
  const user = await requirePageUser("boxes");
  if (!can(user.role, "order_money", "read")) redirect("/boxes/debts");
  const { items, total } = await listOpenDeposits(getDb(), user);
  return (
    <BoxDepositsContent
      items={items}
      total={total}
      showRegistry={user.role === "owner" || user.role === "location_lead"}
    />
  );
}
