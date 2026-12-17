import type { Metadata } from "next";
import UsersPageContent from "@/components/usersPage/UsersPageContent";
import { getDb } from "@/db/client";
import { requireUser } from "@/server/auth";
import { ROLE_LABELS, USER_ROLES } from "@/server/permissions";
import { listUsers } from "@/server/users";
import { accountNavItemsFor, navItemsFor } from "@/utils/navigation";

export const metadata: Metadata = { title: "Користувачі" };

/**
 * Список користувачів системи (лише власник: доступ закриває layout розділу). Фільтр за роллю
 * «таблетками» з кількістю людей (`?role=`, D321) і пошук за ім'ям чи поштою (`?q=`, D336).
 */
export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<{ role?: string; q?: string }>;
}) {
  const user = await requireUser();
  const [users, { role, q }] = await Promise.all([listUsers(getDb(), user), searchParams]);
  const roles = USER_ROLES.map((value) => ({
    value,
    label: ROLE_LABELS[value],
    // Усі ролі, навіть без людей, як у прототипі (D349).
    count: users.filter((item) => item.role === value).length,
  }));
  // «Ролі й доступ» (D322): усі ролі, навіть без людей, з розділами меню з матриці прав.
  const overview = USER_ROLES.map((value) => ({
    role: value,
    label: ROLE_LABELS[value],
    count: users.filter((item) => item.role === value).length,
    sections:
      value === "driver"
        ? ["Telegram-бот"]
        : [...navItemsFor(value, "side"), ...accountNavItemsFor(value)].map((item) => item.label),
  }));
  const selected = roles.some((option) => option.value === role) ? role : undefined;
  // Пошук за ім'ям чи поштою поруч із ролями, як у прототипі (D336); людей мало, тож тут, а не в SQL.
  const needle = (q ?? "").trim().toLowerCase();
  const shown = users.filter(
    (item) =>
      (!selected || item.role === selected) &&
      (!needle || `${item.fullName} ${item.email ?? ""}`.toLowerCase().includes(needle)),
  );
  return (
    <UsersPageContent
      users={shown}
      currentUserId={user.id}
      roles={roles}
      total={users.length}
      overview={overview}
    />
  );
}
