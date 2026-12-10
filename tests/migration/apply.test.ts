import { asc, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rowsOf } from "@/db/rows";
import { seedReferenceData } from "@/db/seed";
import {
  boxDebtsLegacy,
  cashEntries,
  clientContacts,
  clientPrices,
  clients,
  migrationRows,
  migrationRuns,
  orders,
  settings,
} from "@/db/schema";
import { wipeBusinessData } from "@/db/wipe";
import { applyMigration, STOCK_SNAPSHOT_KEY, type ApplyOptions } from "@/migration/apply";
import { buildPlan, type MigrationPlan } from "@/migration/plan";
import { readSources } from "@/migration/sources";
import { createTestDb, type TestDb } from "../db/harness";
import { makeClient, makeProfile } from "../db/helpers";
import { fakeBooks } from "./fixtures";

describe("запис перенесення в базу", () => {
  let ctx: Awaited<ReturnType<typeof createTestDb>>;
  let db: TestDb;
  let options: ApplyOptions;
  let managerId: string;

  const plan = (): MigrationPlan =>
    buildPlan(readSources(fakeBooks(), 2026, 12), { since: "2026-12-01" });

  const count = async (table: string) =>
    Number(
      rowsOf<{ n: number | string }>(
        await db.execute(sql.raw(`select count(*) as n from ${table}`)),
      )[0]!.n,
    );

  beforeAll(async () => {
    ctx = await createTestDb();
    db = ctx.db;
    await seedReferenceData(db);
    const ownerId = (await makeProfile(db, { role: "owner", fullName: "Тест Власник" })).id;
    managerId = (await makeProfile(db, { fullName: "Олексій Тестовий" })).id;
    options = {
      source: "rehearsal",
      actorId: ownerId,
      runDate: "2026-12-10",
      nextNumber: 100_000,
      checksums: { "kyiv.xlsx": "abc" },
    };
  });
  afterAll(async () => {
    await ctx.client.close();
  });

  it("помилка посеред запису скасовує все", async () => {
    const broken = plan();
    broken.debts.push({
      clientCode: "АА1",
      boxTypeCode: "ours_long_46",
      count: 0, // порушує обмеження бази, коли клієнти й замовлення вже вставлені
      sinceDate: null,
      sourceRow: "тест",
    });
    await expect(applyMigration(db, broken, options)).rejects.toThrow();
    expect(await count("clients")).toBe(0);
    expect(await count("orders")).toBe(0);
    expect(await count("migration_runs")).toBe(0);
  });

  it("переносить клієнтів, замовлення, готівку, борги, склад і веде журнал", async () => {
    const result = await applyMigration(db, plan(), options);
    expect(result.counts).toMatchObject({
      clients: 5,
      orders: 5,
      cashEntries: 1,
      boxDebts: 2,
      errors: 1,
      // «Влад» і «Дарина» без профілів: ім'я лишається в примітці.
      managersNotFound: 2,
    });

    const rows = await db.select().from(orders).orderBy(asc(orders.number));
    expect(rows.map((o) => o.number)).toEqual([101, 102, 103, 104, 105]);
    expect(rows[0]).toMatchObject({
      status: "closed",
      isArchive: true,
      total: "3750.00",
      paymentKind: "cash",
    });
    expect(rows[0]!.paidAt).not.toBeNull();
    expect(rows[2]).toMatchObject({ status: "confirmed", total: "2400.00", isArchive: false });
    expect(await count("order_items")).toBe(5);

    const [aa1] = await db.select().from(clients).where(eq(clients.code, "АА1"));
    expect(aa1!.managerId).toBe(managerId);
    const [price] = await db.select().from(clientPrices).where(eq(clientPrices.clientId, aa1!.id));
    expect(price).toMatchObject({ pricePerKg: "75.00", validFrom: "2026-12-10" });
    expect(await db.select().from(clientContacts)).toHaveLength(3);

    const [cash] = await db.select().from(cashEntries);
    expect(cash).toMatchObject({ amount: "3750.00", receivedOn: "2026-12-01", note: "міграція" });
    expect(await db.select().from(boxDebtsLegacy)).toHaveLength(2);
    // Три типи льоду по дві ціни: стара й чинна.
    expect(await count("default_prices")).toBe(6);

    const [stock] = await db.select().from(settings).where(eq(settings.key, STOCK_SNAPSHOT_KEY));
    expect(stock!.value).toMatchObject({ asOf: "2026-12-10" });

    const [run] = await db.select().from(migrationRuns);
    expect(run).toMatchObject({ source: "rehearsal", id: result.runId });
    const journal = await db.select().from(migrationRows);
    expect(journal.filter((r) => r.result === "error")).toEqual([
      expect.objectContaining({ message: "order_status_unknown", targetId: null }),
    ]);
    expect(journal.filter((r) => r.targetTable === "orders")).toHaveLength(5);
    // У журналі лише коди проблем, без назв і телефонів (ТЗ §12).
    for (const row of journal) expect(row.message ?? "").toMatch(/^[a-z_, ]*$/);
  });

  it("нові замовлення отримують номер після заданого", async () => {
    const [client] = await db.select().from(clients).where(eq(clients.code, "АА1"));
    const [location] = await db.select({ id: orders.locationId }).from(orders).limit(1);
    const [created] = await db
      .insert(orders)
      .values({ clientId: client!.id, locationId: location!.id, orderDate: "2026-12-10" })
      .returning({ number: orders.number });
    expect(created!.number).toBe(100_000);
  });

  it("відмовляється працювати в базі з даними", async () => {
    await expect(applyMigration(db, plan(), options)).rejects.toThrow("У базі вже є дані");
  });

  it("повторний прогін після очищення дає ті самі номери, а повна нумерація йде далі", async () => {
    await wipeBusinessData(db);
    await applyMigration(db, plan(), { ...options, nextNumber: "after_max" });
    const rows = await db
      .select({ number: orders.number })
      .from(orders)
      .orderBy(asc(orders.number));
    expect(rows.map((o) => o.number)).toEqual([101, 102, 103, 104, 105]);
    const [client] = await db.select().from(clients).where(eq(clients.code, "АА1"));
    const [location] = await db.select({ id: orders.locationId }).from(orders).limit(1);
    const [created] = await db
      .insert(orders)
      .values({ clientId: client!.id, locationId: location!.id, orderDate: "2026-12-10" })
      .returning({ number: orders.number });
    expect(created!.number).toBe(106);
  });

  it("клієнт, створений раніше, теж зупиняє перенос", async () => {
    await wipeBusinessData(db);
    await makeClient(db);
    await expect(applyMigration(db, plan(), options)).rejects.toThrow("клієнтів: 1");
  });
});
