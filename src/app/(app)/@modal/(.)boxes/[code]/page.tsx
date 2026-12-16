import NewBoxesPage from "@/app/(app)/boxes/new/page";
import BoxPage from "@/app/(app)/boxes/[code]/page";
import RouteModal from "@/components/shared/modal/RouteModal";
import { requirePageUser } from "@/server/page-access";

/**
 * Картка бокса й «Згенерувати бокси» у вікні поверх списку (D320). Напряму за адресою це звичайні
 * сторінки. `/boxes/new` теж потрапляє сюди: Next перехоплює його правилом `/boxes/:code`.
 */
export default async function BoxModal(props: Parameters<typeof BoxPage>[0]) {
  // Доступ до розділу перевіряє його layout, а вікно стоїть поза ним.
  await requirePageUser("boxes");
  if ((await props.params).code === "new") {
    return (
      <RouteModal title="Згенерувати бокси">
        <NewBoxesPage />
      </RouteModal>
    );
  }
  return (
    <RouteModal title="Бокс">
      <BoxPage {...props} />
    </RouteModal>
  );
}
