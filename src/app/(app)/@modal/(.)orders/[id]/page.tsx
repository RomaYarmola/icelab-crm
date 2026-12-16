import NewOrderPage from "@/app/(app)/orders/new/page";
import OrderPage from "@/app/(app)/orders/[id]/page";
import RouteModal from "@/components/shared/modal/RouteModal";
import { requirePageUser } from "@/server/page-access";

interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}

/**
 * Замовлення панеллю справа, нове замовлення вікном (D320). Напряму за адресою це звичайні
 * сторінки. `/orders/new` теж потрапляє сюди: Next перехоплює його правилом `/orders/:id`.
 */
export default async function OrderModal({ params, searchParams }: Props) {
  // Доступ до розділу перевіряє його layout, а вікно стоїть поза ним.
  await requirePageUser("orders");
  if ((await params).id === "new") {
    return (
      <RouteModal title="Нове замовлення" size="wide">
        <NewOrderPage searchParams={searchParams} />
      </RouteModal>
    );
  }
  return (
    <RouteModal title="Замовлення" variant="side">
      <OrderPage params={params} searchParams={searchParams} />
    </RouteModal>
  );
}
