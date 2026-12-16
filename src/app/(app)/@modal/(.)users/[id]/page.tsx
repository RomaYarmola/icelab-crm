import NewUserPage from "@/app/(app)/users/new/page";
import UserPage from "@/app/(app)/users/[id]/page";
import RouteModal from "@/components/shared/modal/RouteModal";
import { requirePageUser } from "@/server/page-access";

/**
 * Користувач і новий користувач у вікні поверх списку (D320). Напряму за адресою це звичайні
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
    <RouteModal title="Користувач">
      <UserPage {...props} />
    </RouteModal>
  );
}
