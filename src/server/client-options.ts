import { and, asc, eq, inArray, type SQL, or } from "drizzle-orm";
import {
  boxTypes,
  clientApplications,
  clientStatuses,
  iceTypes,
  orderSources,
  profiles,
  regions,
} from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { type AppUser, requirePermission } from "./guards";

/**
 * Значення для списків вибору на екранах клієнтів: області, довідники й менеджери. Лише назви й
 * ідентифікатори, без службових полів. Права: як на сам розділ «Клієнти» (читання). Приховані
 * власником значення (D247) у вибір не потрапляють, крім тих, що вже стоять у записі (`keep`):
 * інакше форма картки чи замовлення мовчки скинула б старе значення.
 */

export type Option = { id: string; name: string };

export type ClientFormOptions = {
  regions: { prefix: string; name: string }[];
  iceTypes: Option[];
  applications: Option[];
  statuses: Option[];
  sources: Option[];
  boxTypes: (Option & { capacityKg: string | null; isClientOwned: boolean; kind: string })[];
  /** Хто може бути менеджером клієнта: активні менеджери й власники, а ще той, хто вже стоїть. */
  managers: Option[];
  /** Статус «Активний»: його ставимо новому клієнту. */
  activeStatusId: string | null;
};

/** Видимі значення та ті приховані, що вже стоять у записі. */
export function visible(
  isActive: Parameters<typeof eq>[0],
  id: Parameters<typeof eq>[0],
  keep: readonly string[],
) {
  const ids = keep.filter(Boolean);
  return (ids.length > 0 ? or(eq(isActive, true), inArray(id, ids)) : eq(isActive, true)) as SQL;
}

export async function getClientFormOptions(
  db: AnyPgDatabase,
  actor: AppUser,
  keep: (string | null | undefined)[] = [],
): Promise<ClientFormOptions> {
  const kept = keep.filter((id): id is string => Boolean(id));
  requirePermission(actor, "clients", "read");

  const [regionRows, iceRows, applicationRows, statusRows, sourceRows, boxRows, managerRows] =
    await Promise.all([
      db
        .select({ prefix: regions.prefix, name: regions.name })
        .from(regions)
        .orderBy(asc(regions.sort), asc(regions.name)),
      db
        .select({ id: iceTypes.id, name: iceTypes.name })
        .from(iceTypes)
        .where(visible(iceTypes.isActive, iceTypes.id, kept))
        .orderBy(asc(iceTypes.sort), asc(iceTypes.name)),
      db
        .select({ id: clientApplications.id, name: clientApplications.name })
        .from(clientApplications)
        .where(visible(clientApplications.isActive, clientApplications.id, kept))
        .orderBy(asc(clientApplications.sort), asc(clientApplications.name)),
      db
        .select({ id: clientStatuses.id, name: clientStatuses.name, code: clientStatuses.code })
        .from(clientStatuses)
        .where(visible(clientStatuses.isActive, clientStatuses.id, kept))
        .orderBy(asc(clientStatuses.sort), asc(clientStatuses.name)),
      db
        .select({ id: orderSources.id, name: orderSources.name })
        .from(orderSources)
        .where(visible(orderSources.isActive, orderSources.id, kept))
        .orderBy(asc(orderSources.sort), asc(orderSources.name)),
      db
        .select({
          id: boxTypes.id,
          name: boxTypes.name,
          capacityKg: boxTypes.capacityKg,
          kind: boxTypes.kind,
          isClientOwned: boxTypes.isClientOwned,
        })
        .from(boxTypes)
        .where(visible(boxTypes.isActive, boxTypes.id, kept))
        .orderBy(asc(boxTypes.sort), asc(boxTypes.name)),
      db
        .select({ id: profiles.id, name: profiles.fullName })
        .from(profiles)
        .where(
          and(
            visible(profiles.isActive, profiles.id, kept),
            kept.length > 0
              ? or(inArray(profiles.role, ["manager", "owner"]), inArray(profiles.id, kept))
              : inArray(profiles.role, ["manager", "owner"]),
          ),
        )
        .orderBy(asc(profiles.fullName)),
    ]);

  return {
    regions: regionRows,
    iceTypes: iceRows,
    applications: applicationRows,
    statuses: statusRows.map(({ id, name }) => ({ id, name })),
    sources: sourceRows,
    boxTypes: boxRows,
    managers: managerRows,
    activeStatusId: statusRows.find((row) => row.code === "active")?.id ?? null,
  };
}
