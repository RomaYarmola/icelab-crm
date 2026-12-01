"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db/client";
import { requireUser } from "@/server/auth";
import {
  addDirectoryItem,
  moveDirectoryItem,
  renameDirectoryItem,
  setDirectoryItemHidden,
} from "@/server/directories";
import { readText, runFormAction } from "@/server/form-state";
import type { FormState } from "@/utils/formState";

/**
 * Дії екрана «Довідники» (D247). Права й перевірки робить `server/directories.ts`, тут лише читаємо
 * поля форми. Після кожної зміни оновлюємо екран довідників і списки вибору в інших розділах.
 */

function refresh() {
  revalidatePath("/directories");
  revalidatePath("/", "layout");
}

/** Нове значення довідника; для тари ще вид, місткість і об'єм. */
export async function addDirectoryItemAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await requireUser();
  const values = {
    name: readText(formData, "name"),
    boxKind: readText(formData, "boxKind"),
    capacityKg: readText(formData, "capacityKg"),
    volumeL: readText(formData, "volumeL"),
  };
  return runFormAction(
    async () => {
      await addDirectoryItem(getDb(), actor, readText(formData, "kind"), {
        name: values.name,
        box: { kind: values.boxKind, capacityKg: values.capacityKg, volumeL: values.volumeL },
      });
      refresh();
    },
    { success: `«${values.name.trim()}» додано.`, values },
  );
}

/**
 * Зміна одного значення: `op` = `rename` (нова назва в `name`), `hide`, `show`, `up` чи `down`.
 * Одна дія на рядок, щоб повідомлення про помилку з'являлось біля потрібного значення.
 */
export async function updateDirectoryItemAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await requireUser();
  const kind = readText(formData, "kind");
  const id = readText(formData, "id");
  const op = readText(formData, "op");
  const name = readText(formData, "name");
  const messages: Record<string, string> = {
    rename: "Назву змінено.",
    hide: "Приховано: у виборі цього значення більше немає.",
    show: "Знову у виборі.",
    up: "",
    down: "",
  };
  return runFormAction(
    async () => {
      const db = getDb();
      if (op === "rename") await renameDirectoryItem(db, actor, kind, id, name);
      else if (op === "hide" || op === "show") {
        await setDirectoryItemHidden(db, actor, kind, id, op === "hide");
      } else if (op === "up" || op === "down") await moveDirectoryItem(db, actor, kind, id, op);
      else return;
      refresh();
    },
    { success: messages[op] ?? "", values: { name } },
  );
}
