import { and, eq, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { profiles } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { todayIso } from "@/utils/isoDate";
import { loadRemindersTime } from "./reminders";
import { claimDay } from "./telegram/day-claim";
import { getTelegramToken, sendMessage } from "./telegram/client";
import { kyivTime } from "./telegram/daily-report";

/**
 * Перевірка свіжості резервних копій (B7a, D255). Раз на київський день, разом із ранковими
 * нагадуваннями, питаємо Backblaze B2, коли з'явився найновіший файл у `daily/`. Якщо копії немає
 * понад 36 годин (чи перевірити не вдалося), пишемо власникам у Telegram. Так видно й тихе
 * вимкнення розкладу GitHub, і збій, про який лист GitHub загубився.
 *
 * Ключ Backblaze лише на читання (`B2_READ_KEY_ID`, `B2_READ_KEY`), обмежений бакетом копій;
 * без ключа перевірка мовчки пропускається (dev, прев'ю). Ключ у журнали не потрапляє.
 */

export const BACKUP_MAX_AGE_HOURS = 36;
const STATE_KEY = "backup_freshness";
const PREFIX = "daily/";
const TIMEOUT_MS = 10_000;
const AUTHORIZE_URL = "https://api.backblazeb2.com/b2api/v2/b2_authorize_account";

export type B2ReadKey = { keyId: string; key: string };

export function getB2ReadKey(): B2ReadKey | null {
  const keyId = process.env.B2_READ_KEY_ID?.trim();
  const key = process.env.B2_READ_KEY?.trim();
  return keyId && key ? { keyId, key } : null;
}

export class BackupCheckError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BackupCheckError";
  }
}

const authorizeSchema = z.object({
  apiUrl: z.url(),
  authorizationToken: z.string().min(1),
  allowed: z.object({ bucketId: z.string().nullish() }),
});

const listSchema = z.object({
  files: z.array(
    z.object({
      fileName: z.string(),
      uploadTimestamp: z.number(),
      contentLength: z.number(),
    }),
  ),
});

export type LatestBackup = { fileName: string; uploadedAt: Date; bytes: number };

async function b2Fetch(fetchImpl: typeof fetch, url: string, init: RequestInit, what: string) {
  let response: Response;
  try {
    response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new BackupCheckError(`Backblaze не відповів (${what}).`);
  }
  if (response.status === 401 || response.status === 403) {
    throw new BackupCheckError(
      "Backblaze відхилив ключ на читання: перевірте B2_READ_KEY_ID і B2_READ_KEY у Vercel.",
    );
  }
  if (!response.ok) {
    throw new BackupCheckError(`Backblaze відповів помилкою (${what}, код ${response.status}).`);
  }
  return response.json() as Promise<unknown>;
}

/** Найновіша щоденна копія або `null`, якщо в `daily/` порожньо. */
export async function findLatestBackup(
  readKey: B2ReadKey,
  fetchImpl: typeof fetch = fetch,
): Promise<LatestBackup | null> {
  const basic = Buffer.from(`${readKey.keyId}:${readKey.key}`).toString("base64");
  const auth = authorizeSchema.safeParse(
    await b2Fetch(
      fetchImpl,
      AUTHORIZE_URL,
      { headers: { Authorization: `Basic ${basic}` } },
      "вхід",
    ),
  );
  if (!auth.success) throw new BackupCheckError("Backblaze повернув незрозумілу відповідь (вхід).");
  const bucketId = auth.data.allowed.bucketId;
  if (!bucketId) {
    throw new BackupCheckError("Ключ на читання має бути обмежений бакетом резервних копій.");
  }
  const list = listSchema.safeParse(
    await b2Fetch(
      fetchImpl,
      `${auth.data.apiUrl}/b2api/v2/b2_list_file_names`,
      {
        method: "POST",
        headers: {
          Authorization: auth.data.authorizationToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ bucketId, prefix: PREFIX, maxFileCount: 1000 }),
      },
      "список файлів",
    ),
  );
  if (!list.success) {
    throw new BackupCheckError("Backblaze повернув незрозумілу відповідь (список файлів).");
  }
  const latest = list.data.files.reduce<(typeof list.data.files)[number] | null>(
    (best, file) => (!best || file.uploadTimestamp > best.uploadTimestamp ? file : best),
    null,
  );
  return latest
    ? {
        fileName: latest.fileName,
        uploadedAt: new Date(latest.uploadTimestamp),
        bytes: latest.contentLength,
      }
    : null;
}

export type FreshnessVerdict =
  { ok: true; latest: LatestBackup; ageHours: number } | { ok: false; text: string };

/** Висновок і текст для власника. Вік рахуємо від часу завантаження файлу. */
export function judgeFreshness(
  result: LatestBackup | null | BackupCheckError,
  now: Date,
): FreshnessVerdict {
  if (result instanceof BackupCheckError) {
    return {
      ok: false,
      text: `⚠️ Не вдалося перевірити резервні копії бази. ${result.message}`,
    };
  }
  if (!result) {
    return {
      ok: false,
      text: "⚠️ У сховищі немає жодної щоденної резервної копії бази. Перевірте GitHub → Actions → «Резервна копія бази».",
    };
  }
  const ageHours = Math.floor((now.getTime() - result.uploadedAt.getTime()) / 3_600_000);
  if (ageHours <= BACKUP_MAX_AGE_HOURS) return { ok: true, latest: result, ageHours };
  return {
    ok: false,
    text:
      `⚠️ Остання резервна копія бази зроблена ${ageHours} год тому (понад ${BACKUP_MAX_AGE_HOURS}). ` +
      "Перевірте GitHub → Actions → «Резервна копія бази»: розклад міг зупинитись або впасти.",
  };
}

export type BackupCheckDeps = {
  now?: Date;
  readKey?: B2ReadKey | null;
  fetchImpl?: typeof fetch;
  send?: (chatId: number, text: string) => Promise<unknown>;
};

export type BackupCheckResult =
  | { ran: false; reason: "not_configured" | "not_yet" | "already" }
  | { ran: true; ok: true; ageHours: number }
  | { ran: true; ok: false; text: string; ageHours: number | null; notified: number };

/**
 * Один прохід: не раніше часу ранкових нагадувань і раз на київський день. Коли все добре,
 * нікому не пишемо.
 */
export async function runBackupCheck(
  db: AnyPgDatabase,
  deps: BackupCheckDeps = {},
): Promise<BackupCheckResult> {
  const now = deps.now ?? new Date();
  const readKey = deps.readKey === undefined ? getB2ReadKey() : deps.readKey;
  if (!readKey) return { ran: false, reason: "not_configured" };
  if (kyivTime(now) < (await loadRemindersTime(db))) return { ran: false, reason: "not_yet" };
  const claim = await claimDay(db, STATE_KEY, now, todayIso(now));
  if (!claim) return { ran: false, reason: "already" };

  const latest = await findLatestBackup(readKey, deps.fetchImpl).catch((error: unknown) => {
    if (error instanceof BackupCheckError) return error;
    throw error;
  });
  const verdict = judgeFreshness(latest, now);
  if (verdict.ok) return { ran: true, ok: true, ageHours: verdict.ageHours };

  const send =
    deps.send ??
    (getTelegramToken()
      ? (chatId: number, text: string) => sendMessage(db, { chatId, text })
      : null);
  const owners = await db
    .select({ chat: profiles.telegramUserId })
    .from(profiles)
    .where(
      and(
        eq(profiles.role, "owner"),
        eq(profiles.isActive, true),
        isNotNull(profiles.telegramUserId),
      ),
    );
  let notified = 0;
  if (send) {
    for (const owner of owners) {
      try {
        await send(owner.chat!, verdict.text);
        notified += 1;
      } catch {
        // Один недоступний чат не зупиняє решту.
      }
    }
  }
  if (notified === 0 && owners.length > 0 && send) {
    // Telegram не прийняв жодного повідомлення: звільняємо день, спробуємо з наступним викликом.
    await claim.release();
  }
  const ageHours =
    latest && !(latest instanceof BackupCheckError)
      ? Math.floor((now.getTime() - latest.uploadedAt.getTime()) / 3_600_000)
      : null;
  return { ran: true, ok: false, text: verdict.text, ageHours, notified };
}
