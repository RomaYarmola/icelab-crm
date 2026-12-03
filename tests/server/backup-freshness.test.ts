import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { npSyncState, profiles } from "@/db/schema";
import {
  BackupCheckError,
  findLatestBackup,
  judgeFreshness,
  runBackupCheck,
} from "@/server/backup-freshness";
import { createTestDb, type TestDb } from "../db/harness";
import { makeAppUsers } from "../db/helpers";

const HOUR = 3_600_000;
const MORNING = new Date("2026-12-03T07:30:00Z"); // 09:30 за Києвом
const KEY = { keyId: "test-key-id", key: "test-key" };

type File = { fileName: string; uploadTimestamp: number; contentLength: number };

/** Підробний Backblaze: вхід і список файлів. */
function fakeB2(files: File[], options: { authStatus?: number; bucketId?: string | null } = {}) {
  return vi.fn(async (url: string | URL | Request) => {
    const href = String(url);
    if (href.endsWith("/b2_authorize_account")) {
      if (options.authStatus) return new Response("{}", { status: options.authStatus });
      return Response.json({
        apiUrl: "https://api000.backblazeb2.com",
        authorizationToken: "token",
        allowed: { bucketId: options.bucketId === undefined ? "bucket-1" : options.bucketId },
      });
    }
    if (href.endsWith("/b2_list_file_names")) return Response.json({ files });
    return new Response("{}", { status: 404 });
  }) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
}

const file = (hoursAgo: number, name = `daily/icelab-${hoursAgo}.sql.gz.age`): File => ({
  fileName: name,
  uploadTimestamp: MORNING.getTime() - hoursAgo * HOUR,
  contentLength: 160_000,
});

describe("свіжість резервних копій (B7a, D255)", () => {
  let ctx: Awaited<ReturnType<typeof createTestDb>>;
  let db: TestDb;
  let ownerId: string;

  beforeAll(async () => {
    ctx = await createTestDb();
    db = ctx.db;
    const users = await makeAppUsers(db);
    ownerId = users.owner.id;
    await db.update(profiles).set({ telegramUserId: 111 }).where(eq(profiles.id, ownerId));
    await db.update(profiles).set({ telegramUserId: 222 }).where(eq(profiles.id, users.manager.id));
  });
  afterAll(async () => {
    await ctx.client.close();
  });
  beforeEach(async () => {
    await db.delete(npSyncState).where(eq(npSyncState.key, "backup_freshness"));
  });

  it("найновіша копія за часом завантаження; запит з ключем і бакетом", async () => {
    const fetchImpl = fakeB2([file(30), file(5), file(54)]);
    const latest = await findLatestBackup(KEY, fetchImpl);
    expect(latest?.fileName).toBe("daily/icelab-5.sql.gz.age");
    const [authCall, listCall] = fetchImpl.mock.calls;
    expect((authCall![1] as RequestInit).headers).toEqual({
      Authorization: `Basic ${Buffer.from("test-key-id:test-key").toString("base64")}`,
    });
    expect(String(listCall![0])).toBe("https://api000.backblazeb2.com/b2api/v2/b2_list_file_names");
    expect(JSON.parse(String((listCall![1] as RequestInit).body))).toEqual({
      bucketId: "bucket-1",
      prefix: "daily/",
      maxFileCount: 1000,
    });
  });

  it("помилки Backblaze стають зрозумілими повідомленнями", async () => {
    await expect(findLatestBackup(KEY, fakeB2([], { authStatus: 401 }))).rejects.toThrow(
      /відхилив ключ/,
    );
    await expect(findLatestBackup(KEY, fakeB2([], { bucketId: null }))).rejects.toThrow(
      /обмежений бакетом/,
    );
    expect(await findLatestBackup(KEY, fakeB2([]))).toBeNull();
  });

  it("висновок: до 36 годин добре, далі тривога", () => {
    expect(
      judgeFreshness(
        { fileName: "f", uploadedAt: new Date(MORNING.getTime() - 36 * HOUR), bytes: 1 },
        MORNING,
      ).ok,
    ).toBe(true);
    const stale = judgeFreshness(
      { fileName: "f", uploadedAt: new Date(MORNING.getTime() - 40 * HOUR), bytes: 1 },
      MORNING,
    );
    expect(stale).toEqual({ ok: false, text: expect.stringContaining("40 год тому") });
    expect(judgeFreshness(null, MORNING)).toEqual({
      ok: false,
      text: expect.stringContaining("немає жодної"),
    });
    expect(judgeFreshness(new BackupCheckError("Ключ поганий."), MORNING)).toEqual({
      ok: false,
      text: expect.stringContaining("Ключ поганий."),
    });
  });

  it("без ключа й до 09:00 не перевіряє", async () => {
    const send = vi.fn();
    expect(await runBackupCheck(db, { now: MORNING, readKey: null, send })).toEqual({
      ran: false,
      reason: "not_configured",
    });
    const early = new Date("2026-12-03T05:00:00Z"); // 07:00 за Києвом
    expect(
      await runBackupCheck(db, { now: early, readKey: KEY, fetchImpl: fakeB2([]), send }),
    ).toEqual({ ran: false, reason: "not_yet" });
    expect(send).not.toHaveBeenCalled();
  });

  it("свіжа копія: нікому не пише, другий раз за день не перевіряє", async () => {
    const send = vi.fn();
    const fetchImpl = fakeB2([file(6)]);
    expect(await runBackupCheck(db, { now: MORNING, readKey: KEY, fetchImpl, send })).toEqual({
      ran: true,
      ok: true,
      ageHours: 6,
    });
    expect(await runBackupCheck(db, { now: MORNING, readKey: KEY, fetchImpl, send })).toEqual({
      ran: false,
      reason: "already",
    });
    expect(send).not.toHaveBeenCalled();
  });

  it("стара копія: пише лише власникам з Telegram", async () => {
    const send = vi.fn(async () => undefined);
    const result = await runBackupCheck(db, {
      now: MORNING,
      readKey: KEY,
      fetchImpl: fakeB2([file(50)]),
      send,
    });
    expect(result).toMatchObject({ ran: true, ok: false, ageHours: 50, notified: 1 });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(111, expect.stringContaining("50 год тому"));
  });

  it("збій перевірки теж тривога; Telegram не прийняв — спробуємо знову", async () => {
    const failing = vi.fn(async () => {
      throw new Error("chat not found");
    });
    const fetchImpl = fakeB2([], { authStatus: 401 });
    const first = await runBackupCheck(db, {
      now: MORNING,
      readKey: KEY,
      fetchImpl,
      send: failing,
    });
    expect(first).toMatchObject({ ran: true, ok: false, ageHours: null, notified: 0 });
    const send = vi.fn(async () => undefined);
    const second = await runBackupCheck(db, { now: MORNING, readKey: KEY, fetchImpl, send });
    expect(second).toMatchObject({ ran: true, notified: 1 });
    expect(send).toHaveBeenCalledWith(111, expect.stringContaining("відхилив ключ"));
  });
});
