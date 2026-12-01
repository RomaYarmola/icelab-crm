import { requirePageUser } from "@/server/page-access";

/** Захист екрана «Довідники»: лише власник, інші переходять на свою початкову сторінку. */
export default async function DirectoriesLayout({ children }: { children: React.ReactNode }) {
  await requirePageUser("directories");
  return children;
}
