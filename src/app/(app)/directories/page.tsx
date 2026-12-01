import type { Metadata } from "next";
import DirectoriesContent from "@/components/directoriesPage/DirectoriesContent";
import { getDb } from "@/db/client";
import { DIRECTORY_KINDS, type DirectoryKind, listDirectories } from "@/server/directories";
import { requirePageUser } from "@/server/page-access";
import { addDirectoryItemAction, updateDirectoryItemAction } from "./actions";

export const metadata: Metadata = { title: "Довідники" };

const isKind = (value: string | undefined): value is DirectoryKind =>
  DIRECTORY_KINDS.some((kind) => kind === value);

/** Довідники (B18, D247): власник додає, перейменовує, приховує й переставляє значення. */
export default async function DirectoriesPage({
  searchParams,
}: {
  searchParams: Promise<{ kind?: string }>;
}) {
  const user = await requirePageUser("directories");
  const [directories, query] = await Promise.all([listDirectories(getDb(), user), searchParams]);
  return (
    <DirectoriesContent
      directories={directories}
      activeKind={isKind(query.kind) ? query.kind : "ice_types"}
      actions={{ add: addDirectoryItemAction, update: updateDirectoryItemAction }}
    />
  );
}
