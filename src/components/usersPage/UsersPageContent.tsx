import Fab from "../shared/buttons/Fab";
import ButtonLink from "../shared/buttons/ButtonLink";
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
      <ButtonLink
        href="/users/new"
        className="hidden w-full md:inline-flex lg:w-auto lg:self-start"
      >
        Новий користувач
      </ButtonLink>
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
