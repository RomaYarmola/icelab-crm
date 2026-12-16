import NewClientPage from "@/app/(app)/clients/new/page";
import RouteModal from "@/components/shared/modal/RouteModal";
import { requirePageUser } from "@/server/page-access";

/** Новий клієнт у вікні поверх списку (D320). Напряму за адресою це звичайна сторінка. */
export default async function NewClientPageModal(props: Parameters<typeof NewClientPage>[0]) {
  // Доступ до розділу перевіряє його layout, а вікно стоїть поза ним.
  await requirePageUser("clients");
  return (
    <RouteModal title="Новий клієнт" size="wide">
      <NewClientPage {...props} />
    </RouteModal>
  );
}
