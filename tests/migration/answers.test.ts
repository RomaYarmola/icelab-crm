import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedReferenceData } from "@/db/seed";
import { boxDebtsLegacy, clientPrices, clients, locations } from "@/db/schema";
import { answersSchema, applyAnswers, splitCards, type Answers } from "@/migration/answers";
import { applyMigration } from "@/migration/apply";
import { buildPlan } from "@/migration/plan";
import { readSources, type SourceData } from "@/migration/sources";
import type { AppUser } from "@/server/guards";
import { createTestDb, type TestDb } from "../db/harness";
import { makeClient, makeOrder, makeProfile } from "../db/helpers";
import { fakeBooks } from "./fixtures";

/** Таблиці з ще одним рядком: той самий код АА1, але інша людина. */
function sources(): SourceData {
  const data = readSources(fakeBooks(), 2026, 12);
  const first = data.clients.find((row) => row.location === "kyiv" && row.code === "АА1")!;
  data.clients.push({
    ...first,
    rowNumber: 900,
    name: "Тест Інша Людина",
    phone: "",
    delivery: "",
    price: 82,
    manager: "Дарина",
  });
  return data;
}

describe("відповіді Романа поверх перенесеної бази", () => {
  let ctx: Awaited<ReturnType<typeof createTestDb>>;
  let db: TestDb;
  let owner: AppUser;
  let darynaId: string;
  let answers: Answers;

  const byCode = async (code: string) =>
    (await db.select().from(clients).where(eq(clients.code, code)))[0]!;
  const prices = async (code: string) =>
    db
      .select()
      .from(clientPrices)
      .where(eq(clientPrices.clientId, (await byCode(code)).id))
      .orderBy(asc(clientPrices.validFrom));
  const apply = () =>
    applyAnswers(db, owner, answers, splitCards(sources(), answers.split), "2026-12-14");

  beforeAll(async () => {
    ctx = await createTestDb();
    db = ctx.db;
    await seedReferenceData(db);
    const profile = await makeProfile(db, { role: "owner", fullName: "Тест Власник" });
    owner = {
      id: profile.id,
      email: null,
      fullName: profile.fullName,
      role: "owner",
      locationId: null,
      locationName: null,
    };
    await makeProfile(db, { fullName: "Калько Олексій" });
    darynaId = (await makeProfile(db, { fullName: "Беген Дарина" })).id;
    await applyMigration(db, buildPlan(sources(), { since: "2026-12-01" }), {
      source: "rehearsal",
      actorId: owner.id,
      runDate: "2026-12-10",
      nextNumber: 100_000,
      checksums: {},
    });

    await makeClient(db, { code: "АА501", name: "Головний" });
    const duplicate = await makeClient(db, { code: "501", name: "Дубль" });
    const [kyiv] = await db.select().from(locations).orderBy(locations.code).limit(1);
    await db.insert(clientPrices).values({
      clientId: duplicate.id,
      locationId: kyiv!.id,
      pricePerKg: "55.00",
      validFrom: "2026-12-10",
    });
    await makeClient(db, { code: "502", name: "Зайва картка" });
    const busy = await makeClient(db, { code: "503", name: "Картка із замовленням" });
    const [location] = await db.select().from(locations).limit(1);
    await makeOrder(db, { clientId: busy.id, locationId: location!.id });

    answers = answersSchema.parse({
      boxesFromZero: true,
      hide: ["502", "503"],
      merge: [{ main: "АА501", duplicates: ["501"] }],
      split: ["АА1"],
      prices: { АА1: 72, "501": 58, "502": 10 },
      managers: { АА501: "Дарина" },
    });
  });
  afterAll(async () => {
    await ctx.client.close();
  });

  it("помилка у відповідях нічого не міняє", async () => {
    const report = await applyAnswers(
      db,
      owner,
      { ...answers, names: { АА501: "Зовсім інший клієнт" }, hide: ["502", "999"] },
      new Map(),
      "2026-12-14",
    );
    expect(report.errors).toEqual(
      expect.arrayContaining([
        "999: такої картки в CRM немає.",
        "АА501: за цим кодом тепер інший клієнт.",
      ]),
    );
    expect((await byCode("502")).deletedAt).toBeNull();
  });

  it("розділяє, зводить, прибирає, виправляє ціни й менеджера, закриває борги", async () => {
    const debts = await db.select().from(boxDebtsLegacy);
    const open = debts.reduce((sum, debt) => sum + debt.count - debt.resolvedCount, 0);
    expect(open).toBeGreaterThan(0);

    const report = await apply();

    expect(report.errors).toEqual([]);
    expect(report).toMatchObject({
      split: 1,
      merged: 1,
      hidden: 1,
      prices: 2,
      managers: 1,
      boxes: open,
    });
    expect(report.skipped).toEqual(["503: є замовлення (1), картку не прибрано."]);

    // Друга людина отримала власну картку з ціною й менеджером зі свого рядка.
    const created = (await db.select().from(clients)).find((c) => c.name === "Тест Інша Людина")!;
    expect(created.code).not.toBe("АА1");
    expect(created.managerId).toBe(darynaId);
    expect(created.notes).toContain("Виділено з АА1");
    // Однакова ціна в обох містах (D308).
    expect((await prices(created.code)).map((p) => p.pricePerKg)).toEqual(["82.00", "82.00"]);

    // Імпортована ціна виправлена на місці, без другого рядка.
    expect((await prices("АА1")).map((p) => [p.pricePerKg, p.validFrom])).toEqual([
      ["72.00", "2026-12-10"],
      ["72.00", "2026-12-10"],
    ]);

    // Відповідь про дубль дісталась головній картці.
    const main = await byCode("АА501");
    expect((await byCode("501")).mergedIntoId).toBe(main.id);
    expect(main.managerId).toBe(darynaId);
    expect((await prices("АА501")).map((p) => p.pricePerKg)).toEqual(["58.00"]);

    expect((await byCode("502")).deletedAt).not.toBeNull();
    expect((await byCode("503")).deletedAt).toBeNull();
    const after = await db.select().from(boxDebtsLegacy);
    expect(after).toHaveLength(debts.length);
    expect(after.every((debt) => debt.resolvedCount === debt.count)).toBe(true);
  });

  it("повторний запуск нічого не міняє", async () => {
    const report = await apply();

    expect(report.errors).toEqual([]);
    expect(report).toMatchObject({
      split: 0,
      merged: 0,
      hidden: 0,
      prices: 0,
      managers: 0,
      boxes: 0,
    });
  });
});
