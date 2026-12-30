import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { auditLog, integrationLogs, npScanSheets, orders, shipments } from "@/db/schema";
import { ValidationError } from "@/server/errors";
import { ForbiddenError } from "@/server/guards";
import { NpError } from "@/server/np/client";
import {
  createScanSheets,
  listScanSheets,
  loadScanSheetForPrint,
  parseInsertResult,
} from "@/server/np/scan-sheets";
import { listShipmentDay } from "@/server/np/shipment-day";
import { fetchScanSheetPdf, scanSheetUrl } from "@/server/np/sticker";
import { transitionOrder } from "@/server/order-status";
import { type OrderTestContext, setupOrderTests } from "./order-helpers";

const DAY = "2034-03-10";

type Handler = (props: Record<string, unknown>) => unknown;

/** Підмінений `ScanSheet/insertDocuments`: відповідь за запитом, усі виклики запам'ятовуються. */
function fakeNp(handler: Handler) {
  const calls: Record<string, unknown>[] = [];
  const fetchImpl = vi.fn((_url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as {
      modelName: string;
      calledMethod: string;
      methodProperties: Record<string, unknown>;
    };
    expect(`${body.modelName}/${body.calledMethod}`).toBe("ScanSheet/insertDocuments");
    calls.push(body.methodProperties);
    const result = handler(body.methodProperties);
    const payload =
      typeof result === "object" && result !== null && "errors" in result
        ? { success: false, data: [], ...(result as object) }
        : { success: true, data: result, errors: [] };
    return Promise.resolve(new Response(JSON.stringify(payload)));
  });
  return { calls, api: { apiKey: "key", fetchImpl: fetchImpl as never, retryDelayMs: 0 } };
}

let sheetNo = 0;
/** Нова Пошта додала всі ТТН і повернула номер реєстру. */
const HAPPY: Handler = (props) => {
  sheetNo += 1;
  return [
    {
      Ref: `sheet-ref-${sheetNo}`,
      Number: `105-0000000${sheetNo}`,
      Date: "10.03.2034",
      Errors: [],
      Warnings: [],
      Success: (props.DocumentRefs as string[]).map((ref) => ({ Ref: ref })),
    },
  ];
};

describe("реєстр відправлень Нової Пошти (D366)", () => {
  let t: OrderTestContext;
  const owner = () => t.users.owner;

  /** Замовлення НП на день з уже створеною ТТН у вказаній локації. */
  async function shipped(
    n: number,
    locationId: string,
    status: "created" | "sent" | "error" = "created",
    date = DAY,
  ) {
    const order = await t.create({ orderDate: date, deliveryMethod: "np", locationId }, owner());
    await transitionOrder(t.db, owner(), order.id, "confirmed");
    const [row] = await t.db
      .insert(shipments)
      .values({
        orderId: order.id,
        locationId,
        status,
        npRef: status === "error" ? null : `doc-${n}`,
        ttnNumber: status === "error" ? null : `2045000000000${n}`,
      })
      .returning();
    return row!;
  }

  beforeAll(async () => {
    t = await setupOrderTests();
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });
  beforeEach(async () => {
    await t.db.delete(shipments);
    await t.db.delete(npScanSheets);
  });

  it("усі створені ТТН дня без реєстру, по реєстру на локацію; ТТН позначені номером", async () => {
    await shipped(1, t.location);
    await shipped(2, t.location);
    await shipped(3, t.otherLocation);
    await shipped(4, t.location, "sent"); // уже передана у відділення
    await shipped(5, t.location, "error"); // ТТН не створилась
    await shipped(6, t.location, "created", "2034-03-11"); // інший день
    const np = fakeNp(HAPPY);

    const result = await createScanSheets(t.db, owner(), { date: DAY }, np.api);

    expect(result.errors).toEqual([]);
    expect(result.created).toHaveLength(2);
    expect(np.calls.map((call) => [...(call.DocumentRefs as string[])].sort())).toEqual(
      expect.arrayContaining([["doc-1", "doc-2"], ["doc-3"]]),
    );
    // День у минулому відносно «сьогодні» НП не прийме, тож дата реєстру не раніше сьогодні.
    expect(np.calls[0]!.Date).toMatch(/^\d{2}\.\d{2}\.\d{4}$/);
    const marked = await t.db.select().from(shipments);
    const sheetOf = (ref: string) => marked.find((row) => row.npRef === ref)!.scanSheetId;
    expect(sheetOf("doc-1")).not.toBeNull();
    expect(sheetOf("doc-1")).toBe(sheetOf("doc-2"));
    expect(sheetOf("doc-3")).not.toBe(sheetOf("doc-1"));
    expect(sheetOf("doc-4")).toBeNull();
    expect(sheetOf("doc-6")).toBeNull();

    const sheets = await t.db.select().from(npScanSheets);
    expect(sheets.map((sheet) => sheet.documentsCount).sort()).toEqual([1, 2]);
    expect(sheets.every((sheet) => sheet.createdBy === owner().id)).toBe(true);
    expect(sheets.every((sheet) => sheet.shipDate === DAY)).toBe(true);
    const audit = await t.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.tableName, "np_scan_sheets"));
    expect(audit.length).toBe(2);

    // Рядки екрана: номер реєстру й те, що в новий реєстр уже не піде.
    const day = await listShipmentDay(t.db, owner(), { date: DAY });
    const row1 = day.rows.find((row) => row.shipment?.ttnNumber === "20450000000001")!;
    expect(row1.shipment!.scanSheetNumber).toMatch(/^105-/);
    expect(row1.shipment!.readyForScanSheet).toBe(false);
  });

  it("друге натискання: новий реєстр лише з ТТН, що з'явились після першого", async () => {
    await shipped(1, t.location);
    await createScanSheets(t.db, owner(), { date: DAY }, fakeNp(HAPPY).api);
    await expect(createScanSheets(t.db, owner(), { date: DAY }, fakeNp(HAPPY).api)).rejects.toThrow(
      ValidationError,
    );

    await shipped(2, t.location);
    const day = await listShipmentDay(t.db, owner(), { date: DAY });
    expect(day.rows.filter((row) => row.shipment?.readyForScanSheet)).toHaveLength(1);
    const np = fakeNp(HAPPY);
    const second = await createScanSheets(t.db, owner(), { date: DAY }, np.api);
    expect(np.calls[0]!.DocumentRefs).toEqual(["doc-2"]);
    expect(second.created[0]!.documentsCount).toBe(1);
    expect(await listScanSheets(t.db, owner(), { date: DAY })).toHaveLength(2);
  });

  it("скасоване й переведене на самовивіз замовлення в реєстр не йдуть (D426)", async () => {
    const cancelled = await shipped(1, t.location);
    const pickup = await shipped(2, t.location);
    await shipped(3, t.location);
    await transitionOrder(t.db, owner(), cancelled.orderId, "cancelled", { note: "передумали" });
    await t.db
      .update(orders)
      .set({ deliveryMethod: "pickup" })
      .where(eq(orders.id, pickup.orderId));
    const np = fakeNp(HAPPY);
    await createScanSheets(t.db, owner(), { date: DAY }, np.api);
    expect(np.calls.map((call) => call.DocumentRefs)).toEqual([["doc-3"]]);
  });

  it("локація з шапки і старший локації: лише свої ТТН", async () => {
    await shipped(1, t.location);
    await shipped(2, t.otherLocation);
    const np = fakeNp(HAPPY);
    await createScanSheets(t.db, t.otherLead, { date: DAY, locationId: t.location }, np.api);
    expect(np.calls.map((call) => call.DocumentRefs)).toEqual([["doc-2"]]);
    expect(await listScanSheets(t.db, t.otherLead, { date: DAY })).toHaveLength(1);
    expect(await listScanSheets(t.db, t.users.location_lead, { date: DAY })).toEqual([]);

    const np2 = fakeNp(HAPPY);
    await createScanSheets(t.db, owner(), { date: DAY, locationId: t.location }, np2.api);
    expect(np2.calls.map((call) => call.DocumentRefs)).toEqual([["doc-1"]]);
  });

  it("помилки Нової Пошти: ТТН з помилкою не позначається, інша локація не зупиняється", async () => {
    await shipped(1, t.location);
    await shipped(2, t.location);
    await shipped(3, t.otherLocation);
    const np = fakeNp((props) => {
      const refs = props.DocumentRefs as string[];
      if (refs.includes("doc-3")) return { errors: ["Sender address is invalid"] };
      return [
        {
          Ref: "sheet-x",
          Number: "105-99",
          Data: {
            Errors: [
              { Ref: "doc-2", Number: "20450000000002", Error: "Document already in sheet" },
            ],
            Success: [{ Ref: "doc-1", Number: "20450000000001" }],
          },
        },
      ];
    });
    const result = await createScanSheets(t.db, owner(), { date: DAY }, np.api);
    expect(result.created.map((sheet) => sheet.number)).toEqual(["105-99"]);
    expect(result.created[0]!.documentsCount).toBe(1);
    expect(result.errors).toHaveLength(2);
    expect(result.errors.join(" ")).toContain("ТТН 20450000000002: Document already in sheet");
    expect(result.errors.join(" ")).toContain("Sender address is invalid");
    const marked = await t.db.select().from(shipments);
    expect(marked.filter((row) => row.scanSheetId).map((row) => row.npRef)).toEqual(["doc-1"]);
  });

  it("розбір відповіді: помилка рядком, без списку успішних, без номера", () => {
    const docs = [
      { ref: "a", ttn: "1" },
      { ref: "b", ttn: "2" },
    ];
    expect(parseInsertResult([{ Ref: "r", Number: "105-1" }], docs).included).toEqual(["a", "b"]);
    const byNumber = parseInsertResult(
      [{ Ref: "r", Number: "105-1", Errors: [{ Number: "2", Error: "bad" }] }],
      docs,
    );
    expect(byNumber.included).toEqual(["a"]);
    expect(byNumber.errors).toEqual(["ТТН 2: bad"]);
    const none = parseInsertResult([{ Errors: ["Помилка"] }], docs);
    expect(none.ref).toBeNull();
    expect(none.included).toEqual([]);
    expect(none.errors).toEqual(["Помилка"]);
  });

  it("права: виробництво й бухгалтер не створюють; PDF чужої локації заборонено", async () => {
    await shipped(1, t.location);
    for (const actor of [t.users.production, t.users.accountant, t.otherProduction]) {
      await expect(createScanSheets(t.db, actor, { date: DAY }, fakeNp(HAPPY).api)).rejects.toThrow(
        ForbiddenError,
      );
    }
    const result = await createScanSheets(t.db, t.users.manager, { date: DAY }, fakeNp(HAPPY).api);
    const id = result.created[0]!.id;
    expect((await loadScanSheetForPrint(t.db, t.users.location_lead, id)).number).toMatch(/^105-/);
    await expect(loadScanSheetForPrint(t.db, t.otherLead, id)).rejects.toThrow(ForbiddenError);
    await expect(loadScanSheetForPrint(t.db, owner(), "not-a-uuid")).rejects.toThrow(
      ValidationError,
    );
  });

  it("PDF реєстру: адреса друку кабінету, ключ не потрапляє в помилки й журнал", async () => {
    expect(scanSheetUrl("ref-1", "k")).toBe(
      "https://my.novaposhta.ua/scanSheet/printScanSheet/refs[]/ref-1/type/pdf/apiKey/k",
    );
    const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 1, 2, 3]);
    const okFetch = vi.fn(() => Promise.resolve(new Response(pdf, { status: 200 })));
    const bytes = await fetchScanSheetPdf(t.db, "ref-1", {
      apiKey: "SECRETKEY",
      fetchImpl: okFetch as never,
    });
    expect(bytes.length).toBe(pdf.length);
    const html = vi.fn(() => Promise.resolve(new Response("<html>err</html>", { status: 200 })));
    const error = await fetchScanSheetPdf(t.db, "ref-1", {
      apiKey: "SECRETKEY",
      fetchImpl: html as never,
    }).catch((e) => e);
    expect(error).toBeInstanceOf(NpError);
    expect(error.message).toContain("реєстр");
    expect(error.message).not.toContain("SECRETKEY");
    const logs = JSON.stringify(await t.db.select().from(integrationLogs));
    expect(logs).not.toContain("SECRETKEY");
    expect(logs).toContain("printScanSheet");
  });
});
