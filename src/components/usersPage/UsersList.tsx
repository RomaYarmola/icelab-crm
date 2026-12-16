import Link from "next/link";
import { ALL_LOCATIONS_LABEL } from "@/constants/constants";
import { roleLabelOf } from "@/server/permissions";
import type { UserListItem } from "@/server/users";
import EmptyState from "../shared/emptyState/EmptyState";
import Tag from "../shared/chips/Tag";
import UsersIcon from "../shared/icons/UsersIcon";
import Text from "../shared/texts/Text";
import SubTitle from "../shared/titles/SubTitle";
import { getCardClassName } from "@/components/shared/cards/cardStyles";

interface UsersListProps {
  users: UserListItem[];
}

/** Список користувачів (на комп'ютері в дві колонки): картка веде на екран користувача. Вимкнені позначені й стоять у кінці. */
export default function UsersList({ users }: UsersListProps) {
  if (users.length === 0) {
    return <EmptyState icon={<UsersIcon className="size-10" />} title="Користувачів ще немає" />;
  }

  return (
    <ul className="grid gap-3 lg:grid-cols-2">
      {users.map((user) => (
        <li key={user.id}>
          <Link
            href={`/users/${user.id}`}
            className={getCardClassName({ interactive: true, className: "flex flex-col gap-1" })}
          >
            <div className="flex items-start justify-between gap-3">
              <SubTitle className="min-w-0 truncate">{user.fullName}</SubTitle>
              {user.isActive ? null : (
                <Tag className="min-h-0 shrink-0 px-2 py-0.5 lg:min-h-0 lg:px-2">Вимкнено</Tag>
              )}
            </div>
            <Text variant="muted">
              {roleLabelOf(user)} · {user.locationName ?? ALL_LOCATIONS_LABEL}
            </Text>
            <Text variant="muted" className="truncate">
              {user.email ?? "E-mail не вказано"}
            </Text>
          </Link>
        </li>
      ))}
    </ul>
  );
}
