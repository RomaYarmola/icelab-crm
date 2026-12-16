import NewUserPage from "@/app/(app)/users/new/page";
import UserPage from "@/app/(app)/users/[id]/page";
import RouteModal from "@/components/shared/modal/RouteModal";
import { requirePageUser } from "@/server/page-access";

/**
 * Користувач бічною панеллю, новий користувач вікном поверх списку (D320, D321). Напряму за адресою це звичайні
 * сторінки. `/users/new` теж потрапляє сюди: Next перехоплює його правилом `/users/:id`.
 */
export default async function UserModal(props: Parameters<typeof UserPage>[0]) {
  // Доступ до розділу перевіряє його layout, а вікно стоїть поза ним.
  await requirePageUser("users");
  if ((await props.params).id === "new") {
    return (
      <RouteModal title="Новий користувач">
        <NewUserPage />
      </RouteModal>
    );
  }
  return (
    <RouteModal title="Користувач" variant="side">
      <UserPage {...props} />
    </RouteModal>
  );
}
