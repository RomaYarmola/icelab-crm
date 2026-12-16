import Fab from "../shared/buttons/Fab";
import HeaderAction from "../shared/header/HeaderAction";
import FilterChips from "../shared/chips/FilterChips";
import type { UserListItem } from "@/server/users";
import ListToolbar from "../shared/search/ListToolbar";
import SearchField from "../shared/search/SearchField";
import RolesOverview, { type RoleOverview } from "./RolesOverview";
import UsersList from "./UsersList";

interface UsersPageContentProps {
  users: UserListItem[];
  /** Хто дивиться: його картка з позначкою «це ви». */
  currentUserId?: string;
  /** Ролі, що є серед користувачів, з кількістю людей (фільтр «таблетками», D321). */
  roles: { value: string; label: string; count: number }[];
  /** Скільки користувачів усього, для «Усі». */
  total: number;
  /** «Ролі й доступ» під списком (D322); у каталозі `/ui-kit` немає. */
  overview?: RoleOverview[];
}

/** Екран «Користувачі»: «Новий користувач», фільтр за роллю, список і «Ролі й доступ». */
/** Куди `RowList` ставить перемикач вигляду: у рядок пошуку й ролей (D336). */
const USERS_CONTROLS_ID = "users-controls";

export default function UsersPageContent({
  users,
  currentUserId,
  roles,
  total,
  overview,
}: UsersPageContentProps) {
  return (
    <div className="flex flex-col gap-4">
      {/* На телефоні нового користувача відкриває кругла кнопка «+» (D320). */}
      <Fab href="/users/new" label="Новий користувач" />
      <HeaderAction href="/users/new">Новий користувач</HeaderAction>
      <ListToolbar
        controlsId={USERS_CONTROLS_ID}
        search={<SearchField label="Пошук користувача" placeholder="Ім'я або пошта" />}
      >
        <FilterChips
          paramName="role"
          label="Роль"
          all={{ label: "Усі", count: total }}
          options={roles}
        />
      </ListToolbar>
      <UsersList users={users} currentUserId={currentUserId} switchSlotId={USERS_CONTROLS_ID} />
      {overview ? <RolesOverview roles={overview} /> : null}
    </div>
  );
}
