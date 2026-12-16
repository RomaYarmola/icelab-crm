import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import { makeClient } from "./helpers";

/**
 * Міграція `0045` (D308) додає місто до цін клієнта: наявні ціни мають стати однаковими в усіх містах.
 * Звичайні тести проганяють міграції на порожній базі й цього не бачать, тож тут база спершу
 * доходить до `0044`, наповнюється цінами й лише потім отримує `0045`.
 */

const TAG = "0045_client_price_location";
const BOOTSTRAP = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, email text, last_sign_in_at timestamptz);
`;

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

async function dbBefore0045() {
  const folder = mkdtempSync(join(tmpdir(), "icelab-migrations-"));
  cleanups.push(() => rmSync(folder, { recursive: true, force: true }));
  cpSync("./drizzle", folder, { recursive: true });
  const journalPath = join(folder, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as { entries: { tag: string }[] };
  journal.entries = journal.entries.filter((entry) => entry.tag !== TAG);
  writeFileSync(journalPath, JSON.stringify(journal));

  const client = new PGlite({ extensions: { pg_trgm } });
  cleanups.push(() => client.close());
  await client.exec(BOOTSTRAP);
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: folder });

  const statements = readFileSync(`./drizzle/${TAG}.sql`, "utf8")
    .split("--> statement-breakpoint")
    .map((part) => part.trim())
    .filter(Boolean);
  const apply = async () => {
    for (const statement of statements) await client.exec(statement);
  };
  return { db, apply };
}

describe("міграція 0045: ціни клієнтів за містами", () => {
  it("кожна наявна ціна, відкрита чи закрита, дістає рядок для кожного міста з тими самими датами", async () => {
    const { db, apply } = await dbBefore0045();
    await db.execute(sql`
      insert into locations (code, name) values ('a-kyiv', 'Київ'), ('b-lviv', 'Львів')`);
    const [ice] = await db.insert(schema.iceTypes).values({ code: "m3", name: "3 мм" }).returning();
    const client = await makeClient(db);
    await db.execute(sql`
      insert into client_prices (client_id, ice_type_id, price_per_kg, min_kg, valid_from, valid_to)
      values
        (${client.id}, ${ice!.id}, 70, 0, '2026-01-01', '2026-06-30'),
        (${client.id}, ${ice!.id}, 75, 0, '2026-07-01', null),
        (${client.id}, null, 60, 0, '2026-07-01', null)`);

    await apply();

    const rows = (
      await db.execute(sql`
        select l.code, cp.ice_type_id is null as any_type, cp.price_per_kg::text as price,
               cp.valid_from::text as valid_from, cp.valid_to::text as valid_to
        from client_prices cp join locations l on l.id = cp.location_id
        order by l.code, any_type, cp.valid_from`)
    ).rows;
    const expected = [
      { any_type: false, price: "70.00", valid_from: "2026-01-01", valid_to: "2026-06-30" },
      { any_type: false, price: "75.00", valid_from: "2026-07-01", valid_to: null },
      { any_type: true, price: "60.00", valid_from: "2026-07-01", valid_to: null },
    ];
    expect(rows).toEqual([
      ...expected.map((row) => ({ code: "a-kyiv", ...row })),
      ...expected.map((row) => ({ code: "b-lviv", ...row })),
    ]);
  });

  it("на порожній базі проходить, колонка міста обовʼязкова", async () => {
    const { db, apply } = await dbBefore0045();
    await apply();
    const columns = (
      await db.execute(sql`
        select is_nullable from information_schema.columns
        where table_name = 'client_prices' and column_name = 'location_id'`)
    ).rows;
    expect(columns).toEqual([{ is_nullable: "NO" }]);
  });

  it("якщо ціни є, а міст немає, міграція зупиняється, а не губить ціни мовчки", async () => {
    const { db, apply } = await dbBefore0045();
    const client = await makeClient(db);
    await db.execute(sql`
      insert into client_prices (client_id, price_per_kg, min_kg, valid_from)
      values (${client.id}, 70, 0, '2026-01-01')`);
    await expect(apply()).rejects.toThrow();
    const left = (await db.execute(sql`select count(*)::int as n from client_prices`)).rows;
    expect(left).toEqual([{ n: 1 }]);
  });
});
