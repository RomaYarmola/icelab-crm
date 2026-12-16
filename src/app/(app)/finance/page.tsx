import { redirect } from "next/navigation";

/** «Фінрезультат» з меню відкривається на вкладці «Звіт», як у прототипі (D332). */
export default function FinancePage() {
  redirect("/finance/report");
}
