import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  createClientAction,
  findSimilarClientsAction,
  previewClientCodeAction,
} from "@/app/(app)/clients/actions";
import NewClientContent from "@/components/clientsPage/NewClientContent";
import { getDb } from "@/db/client";
import { requireUser } from "@/server/auth";
import { getClientFormOptions } from "@/server/client-options";
import { type DraftClientData, loadDraftForNewClient } from "@/server/intake/new-client";
import { can } from "@/server/permissions";

export const metadata: Metadata = { title: "Новий клієнт" };

/**
 * Створення клієнта. Лише ті, хто може змінювати клієнтів; решту повертаємо до списку. `?draft=`:
 * форма заповнена даними заявки з цієї чернетки (D294); в адресі лише її ідентифікатор.
 */
export default async function NewClientPage({
  searchParams,
}: {
  searchParams?: Promise<{ draft?: string }>;
}) {
  const user = await requireUser();
  if (!can(user.role, "clients", "write")) redirect("/clients");

  const db = getDb();
  const draftId = (await searchParams)?.draft;
  let draft: DraftClientData | undefined;
  if (z.uuid().safeParse(draftId).success) {
    const found = await loadDraftForNewClient(db, user, draftId!);
    // Клієнт у чернетці вже є чи її вже обробили: нового клієнта «для неї» не пропонуємо.
    if (found.state === "has_client") redirect(`/orders/${draftId}/edit`);
    if (found.state === "missing") redirect("/orders/drafts");
    draft = found.data;
  }

  const options = await getClientFormOptions(db, user);
  return (
    <NewClientContent
      draft={draft}
      options={options}
      defaultManagerId={options.managers.some((manager) => manager.id === user.id) ? user.id : ""}
      actions={{
        create: createClientAction,
        previewCode: previewClientCodeAction,
        findSimilar: findSimilarClientsAction,
      }}
    />
  );
}
