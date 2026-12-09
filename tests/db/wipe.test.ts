import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rowsOf } from "@/db/rows";
import { seedReferenceData } from "@/db/seed";
import { cashEntries, clients, orders } from "@/db/schema";
import { countTables, STAGING_KEEP_TABLES, STAGING_WIPE_TABLES, wipeBusinessData } from "@/db/wipe";
import { createTestDb, type TestDb } from "./harness";
import { makeClient, makeLocation, makeOrder, makeProfile } from "./helpers";

describe("очищення бізнес-даних staging (D279)", () => {
  let ctx: Awaited<ReturnType<typeof createTestDb>>;
  let db: TestDb;
  let locationId: string;
  let ownerId: string;

  beforeAll(async () => {
    ctx = await createTestDb();
    db = ctx.db;
    await seedReferenceData(db);
    locationId = (await makeLocation(db)).id;
    ownerId = (await makeProfile(db, { role: "owner" })).id;
  });
  afterAll(async () => {
    await ctx.client.close();
  });

  /** Створює клієнта, два замовлення й запис готівки по одному з них. */
  async function fillBusinessData() {
    const client = await makeClient(db);
    const first = await makeOrder(db, {
      clientId: client.id,
      locationId,
      status: "shipped",
      pricePerKgSnapshot: "75",
      paymentKind: "cash",
    });
    await makeOrder(db, { clientId: client.id, locationId });
    await db.insert(cashEntries).values({
      orderId: first.id,
      locationId,
      amount: "500",
      receivedOn: "2026-11-13",
      enteredBy: ownerId,
    });
    return { client, first };
  }

  it("кожна таблиця схеми public віднесена рівно до одного зі списків", async () => {
    const tables = rowsOf<{ name: string }>(
      await db.execute(sql`select tablename as name from pg_tables where schemaname = 'public'`),
    ).map((row) => row.name);

    const wipe: readonly string[] = STAGING_WIPE_TABLES;
    const keep: readonly string[] = STAGING_KEEP_TABLES;
    expect(wipe.filter((name) => keep.includes(name))).toEqual([]);
    expect([...wipe, ...keep].sort()).toEqual([...tables].sort());
  });

  it("видаляє бізнес-дані, а акаунти, довідники й налаштування лишає", async () => {
    await fillBusinessData();
    const before = await countTables(db, [...STAGING_WIPE_TABLES, ...STAGING_KEEP_TABLES]);
    expect(before.clients).toBe(1);
    expect(before.orders).toBe(2);
    expect(before.cash_entries).toBe(1);
    expect(before.audit_log).toBeGreaterThan(0);

    const { wiped, kept } = await wipeBusinessData(db);
    expect(wiped.clients).toBe(1);
    expect(wiped.orders).toBe(2);
    expect(wiped.cash_entries).toBe(1);

    const after = await countTables(db, [...STAGING_WIPE_TABLES, ...STAGING_KEEP_TABLES]);
    for (const table of STAGING_WIPE_TABLES) expect(after[table], table).toBe(0);
    for (const table of STAGING_KEEP_TABLES) expect(after[table], table).toBe(before[table]);
    expect(kept.profiles).toBe(before.profiles);
    expect(kept.ice_types).toBeGreaterThan(0);
    expect(kept.settings).toBeGreaterThan(0);
  });

  it("обходить тригери, які не дають видаляти готівку звичайним DELETE", async () => {
    await fillBusinessData();
    await expect(db.delete(cashEntries)).rejects.toThrow();
    expect((await countTables(db, ["cash_entries"])).cash_entries).toBe(1);

    await wipeBusinessData(db);
    expect((await countTables(db, ["cash_entries"])).cash_entries).toBe(0);
  });

  it("скидає лічильник номерів замовлень", async () => {
    const { client } = await fillBusinessData();
    const last = await db.select({ number: orders.number }).from(orders);
    expect(Math.max(...last.map((row) => row.number))).toBeGreaterThan(1);

    await wipeBusinessData(db);
    const again = await makeClient(db);
    const order = await makeOrder(db, { clientId: again.id, locationId });
    expect(order.number).toBe(1);
    expect(client.id).not.toBe(again.id);
  });

  it("на порожній базі теж працює", async () => {
    await wipeBusinessData(db);
    const { wiped } = await wipeBusinessData(db);
    expect(Object.values(wiped).every((count) => count === 0)).toBe(true);
  });

  it("не зачіпає таблицю, що лишається, але посилається на таку, що очищається: відмовляє й відкочує", async () => {
    const { client } = await fillBusinessData();
    await db.execute(sql`create table tmp_ref (client_id uuid references clients (id))`);
    try {
      await db.execute(sql`insert into tmp_ref (client_id) values (${client.id})`);

      await expect(wipeBusinessData(db)).rejects.toThrow();

      // Транзакція відкотилася: нічого не видалено.
      expect(await db.select().from(clients).where(eq(clients.id, client.id))).toHaveLength(1);
      expect((await countTables(db, ["tmp_ref"])).tmp_ref).toBe(1);
    } finally {
      await db.execute(sql`drop table tmp_ref`);
      await wipeBusinessData(db);
    }
  });
});
