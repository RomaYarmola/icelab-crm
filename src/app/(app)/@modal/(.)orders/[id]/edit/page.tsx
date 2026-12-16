import EditOrderPage from "@/app/(app)/orders/[id]/edit/page";
import RouteModal from "@/components/shared/modal/RouteModal";
import { requirePageUser } from "@/server/page-access";

/** Змінити замовлення у вікні поверх списку (D320). Напряму за адресою це звичайна сторінка. */
export default async function EditOrderPageModal(props: Parameters<typeof EditOrderPage>[0]) {
  // Доступ до розділу перевіряє його layout, а вікно стоїть поза ним.
  await requirePageUser("orders");
  return (
    <RouteModal title="Змінити замовлення" size="wide">
      <EditOrderPage {...props} />
    </RouteModal>
  );
}
