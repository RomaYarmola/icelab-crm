import { ALL_LOCATIONS_LABEL } from "@/constants/constants";
import { roleLabelOf } from "@/server/permissions";
import type { UserRole } from "@/server/permissions";
import type { UserListItem } from "@/server/users";
import { formatTime } from "@/utils/formatDate";
import { todayIso } from "@/utils/isoDate";
import { dayLabel } from "@/utils/productionView";
import EmptyState from "../shared/emptyState/EmptyState";
import Tag, { type TagVariant } from "../shared/chips/Tag";
import UsersIcon from "../shared/icons/UsersIcon";
import ModalButton from "../shared/modal/ModalButton";
import RowItem from "../shared/rowList/RowItem";
import RowList from "../shared/rowList/RowList";
import ResetPasswordForm from "./ResetPasswordForm";

interface UsersListProps {
  users: UserListItem[];
  /** Хто дивиться: його картка з позначкою «це ви». */
  currentUserId?: string;
  /** Куди поставити перемикач вигляду (id елемента в рядку пошуку). */
  switchSlotId?: string;
}

/** Колір мітки ролі, як у прототипі (D336). */
const ROLE_TAGS: Record<UserRole, TagVariant> = {
  owner: "navy",
  manager: "blue",
  location_lead: "green",
  production: "amber",
  accountant: "neutral",
  driver: "neutral",
};

/** «Сьогодні, 09:41», «Вчора, 18:30» чи дата. */
function lastSeen(at: Date | null) {
  if (!at) return "ще не заходив(ла)";
  return `Заходив(ла): ${dayLabel(todayIso(at), todayIso())}, ${formatTime(at)}`;
}

/**
 * Список користувачів рядками чи картками (D318, типово картки, як у прототипі): рядок відкриває
 * користувача бічною панеллю, «Новий пароль» вікном просто з рядка (D321). Вимкнені бліді,
 * позначені й стоять у кінці. Картка як у прототипі (D336): «це ви», локація й останній вхід,
 * кольорова мітка ролі.
 */
export default function UsersList({ users, currentUserId, switchSlotId }: UsersListProps) {
  if (users.length === 0) {
    return <EmptyState icon={<UsersIcon className="size-10" />} title="Нікого не знайдено" />;
  }

  return (
    <RowList label="Користувачі" storageKey="users" fallback="cards" switchSlotId={switchSlotId}>
      {users.map((user) => (
        <RowItem
          key={user.id}
          href={`/users/${user.id}`}
          avatar={user.fullName.slice(0, 1)}
          title={user.fullName}
          code={user.id === currentUserId ? "це ви" : undefined}
          lines={[
            user.email ?? "E-mail не вказано",
            `${user.locationName ?? ALL_LOCATIONS_LABEL} · ${
              user.isActive ? lastSeen(user.lastSignInAt) : "Доступ вимкнено"
            }`,
          ]}
          isMuted={!user.isActive}
          side={
            <>
              <Tag variant={ROLE_TAGS[user.role]}>{roleLabelOf(user)}</Tag>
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
