import { ALL_LOCATIONS_LABEL } from "@/constants/constants";
import { roleLabelOf } from "@/server/permissions";
import type { UserListItem } from "@/server/users";
import EmptyState from "../shared/emptyState/EmptyState";
import Tag from "../shared/chips/Tag";
import UsersIcon from "../shared/icons/UsersIcon";
import ModalButton from "../shared/modal/ModalButton";
import RowItem from "../shared/rowList/RowItem";
import RowList from "../shared/rowList/RowList";
import ResetPasswordForm from "./ResetPasswordForm";

interface UsersListProps {
  users: UserListItem[];
}

/**
 * Список користувачів рядками чи картками (D318, типово картки, як у прототипі): рядок відкриває
 * користувача бічною панеллю, «Новий пароль» вікном просто з рядка (D321). Вимкнені бліді,
 * позначені й стоять у кінці.
 */
export default function UsersList({ users }: UsersListProps) {
  if (users.length === 0) {
    return <EmptyState icon={<UsersIcon className="size-10" />} title="Користувачів ще немає" />;
  }

  return (
    <RowList label="Користувачі" storageKey="users" fallback="cards">
      {users.map((user) => (
        <RowItem
          key={user.id}
          href={`/users/${user.id}`}
          avatar={user.fullName.slice(0, 1)}
          title={user.fullName}
          lines={[
            user.email ?? "E-mail не вказано",
            `${roleLabelOf(user)} · ${user.locationName ?? ALL_LOCATIONS_LABEL}`,
          ]}
          isMuted={!user.isActive}
          side={
            <>
              {user.isActive ? null : <Tag variant="red">Вимкнено</Tag>}
              <ModalButton
                label="Новий пароль"
                title="Новий пароль"
                subtitle={user.email ? `${user.fullName} · ${user.email}` : user.fullName}
                buttonVariant="ghost"
                buttonSize="sm"
              >
                <ResetPasswordForm userId={user.id} />
              </ModalButton>
            </>
          }
        />
      ))}
    </RowList>
  );
}
