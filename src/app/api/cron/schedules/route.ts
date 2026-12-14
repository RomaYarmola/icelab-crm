import { getDb } from "@/db/client";
import { isCronRequest } from "@/server/cron-auth";
import { reportError } from "@/server/error-log";
import { runSchedules } from "@/server/order-schedules";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const noStore = { "Cache-Control": "no-store" };

/**
 * Розклад: раз на добу вночі (D292). Кожному діючому графіку додає замовлення, яких бракує на місяць
 * наперед; повторний виклик нічого не дублює. Без правильного секрету в `x-cron-secret` це 401.
 */
async function handle(request: Request): Promise<Response> {
  if (!isCronRequest(request)) {
    return Response.json({ error: "Немає доступу." }, { status: 401, headers: noStore });
  }
  try {
    return Response.json(await runSchedules(getDb()), { headers: noStore });
  } catch (error) {
    await reportError({ source: "route", error, path: "/api/cron/schedules" });
    return Response.json({ error: "Помилка сервера." }, { status: 500, headers: noStore });
  }
}

export const GET = handle;
export const POST = handle;
