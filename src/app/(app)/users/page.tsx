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
 * «таблетками» з кількістю людей (`?role=`, D321).
 */
export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<{ role?: string }>;
}) {
  const user = await requireUser();
  const [users, { role }] = await Promise.all([listUsers(getDb(), user), searchParams]);
  const roles = USER_ROLES.map((value) => ({
    value,
    label: ROLE_LABELS[value],
    count: users.filter((item) => item.role === value).length,
  })).filter((option) => option.count > 0);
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
  return (
    <UsersPageContent
      users={selected ? users.filter((item) => item.role === selected) : users}
      roles={roles}
      total={users.length}
      overview={overview}
    />
  );
}
