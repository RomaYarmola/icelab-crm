import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { integrationLogs } from "@/db/schema";
import { pruneIntegrationLogs } from "@/server/integration-log-cleanup";
import { createTestDb, type TestDb } from "../db/harness";

const NOW = new Date("2026-12-01T10:00:00Z");
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000);

describe("очищення журналу зовнішніх викликів (ТЗ 8.7, D245)", () => {
  let ctx: Awaited<ReturnType<typeof createTestDb>>;
  let db: TestDb;

  beforeAll(async () => {
    ctx = await createTestDb();
    db = ctx.db;
  });
  afterAll(async () => {
    await ctx.client.close();
  });

  it("видаляє записи, старші за 90 днів, і лишає новіші", async () => {
    await db.insert(integrationLogs).values([
      { service: "np", operation: "старий", createdAt: daysAgo(200) },
      { service: "monobank", operation: "майже 91 день", createdAt: daysAgo(90.01) },
      { service: "np", operation: "рівно 89 днів", createdAt: daysAgo(89) },
      { service: "telegram", operation: "сьогодні", createdAt: daysAgo(0) },
    ]);
    expect(await pruneIntegrationLogs(db, NOW)).toBe(2);
    const left = (await db.select().from(integrationLogs)).map((row) => row.operation).sort();
    expect(left).toEqual(["рівно 89 днів", "сьогодні"]);
  });

  it("повторний запуск нічого не видаляє", async () => {
    expect(await pruneIntegrationLogs(db, NOW)).toBe(0);
  });
});
