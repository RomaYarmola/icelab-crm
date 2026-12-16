import Fab from "../shared/buttons/Fab";
import HeaderAction from "../shared/header/HeaderAction";
import FilterChips from "../shared/chips/FilterChips";
import type { UserListItem } from "@/server/users";
import RolesOverview, { type RoleOverview } from "./RolesOverview";
import UsersList from "./UsersList";

interface UsersPageContentProps {
  users: UserListItem[];
  /** Ролі, що є серед користувачів, з кількістю людей (фільтр «таблетками», D321). */
  roles: { value: string; label: string; count: number }[];
  /** Скільки користувачів усього, для «Усі». */
  total: number;
  /** «Ролі й доступ» під списком (D322); у каталозі `/ui-kit` немає. */
  overview?: RoleOverview[];
}

/** Екран «Користувачі»: «Новий користувач», фільтр за роллю, список і «Ролі й доступ». */
export default function UsersPageContent({ users, roles, total, overview }: UsersPageContentProps) {
  return (
    <div className="flex flex-col gap-4">
      {/* На телефоні нового користувача відкриває кругла кнопка «+» (D320). */}
      <Fab href="/users/new" label="Новий користувач" />
      <HeaderAction href="/users/new">Новий користувач</HeaderAction>
      <FilterChips
        paramName="role"
        label="Роль"
        all={{ label: "Усі", count: total }}
        options={roles}
      />
      <UsersList users={users} />
      {overview ? <RolesOverview roles={overview} /> : null}
    </div>
  );
}
