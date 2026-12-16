import Fab from "../shared/buttons/Fab";
import ButtonLink from "../shared/buttons/ButtonLink";
import type { UserListItem } from "@/server/users";
import UsersList from "./UsersList";

/** Екран «Користувачі»: перехід назад, «Новий користувач» і список. */
export default function UsersPageContent({ users }: { users: UserListItem[] }) {
  return (
    <div className="flex flex-col gap-6">
      {/* На телефоні нового користувача відкриває кругла кнопка «+» (D320). */}
      <Fab href="/users/new" label="Новий користувач" />
      <ButtonLink
        href="/users/new"
        className="hidden w-full md:inline-flex lg:w-auto lg:self-start"
      >
        Новий користувач
      </ButtonLink>
      <UsersList users={users} />
    </div>
  );
}
