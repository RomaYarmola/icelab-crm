import { describe, expect, it } from "vitest";
import { buildPlan, listPrice, LEGACY_BOX_TYPE } from "@/migration/plan";
import { maskPhones, problemsCsv, summaryLines } from "@/migration/report";
import { assertEnvironment, assertRehearsed, nextNumberFor, resolveRun } from "@/migration/run";
import { readSources } from "@/migration/sources";
import { fakeBooks } from "./fixtures";

const data = () => readSources(fakeBooks(), 2026, 12);
const december = () => buildPlan(data(), { since: "2026-12-01" });

describe("читання трьох книг", () => {
  it("збирає клієнтів, замовлення, реєстр, ціни й склад, усі колонки на місці", () => {
    const source = data();
    expect(source.sheets.filter((s) => s.missing.length > 0)).toEqual([]);
    expect(source.clients).toHaveLength(5);
    // Рядок «Разом» не є замовленням.
    expect(source.orders).toHaveLength(7);
    expect(source.registry).toHaveLength(4);
    expect(source.pricesByNumber.get(101)).toBe(75);
    expect(source.stock).toEqual([
      ["Найменування", "Кількість"],
      ["Пакети", "40"],
    ]);
  });

  it("бере ціни клієнтів із блоку місяця переносу, а не з першого", () => {
    expect(data().clientPrices.map((r) => [r.code, r.price, r.sheet])).toEqual([
      ["АА1", 75, "розрахунки / всі клієнти (Грудень)"],
    ]);
    // Блоку за січень ще немає: найближчий попередній це грудень.
    expect(readSources(fakeBooks(), 2026, 1).clientPrices[0]?.price).toBe(75);
    expect(readSources(fakeBooks(), 2026, 11).clientPrices[0]?.price).toBe(65);
  });

  it("повідомляє про відсутній аркуш", () => {
    const books = fakeBooks();
    books.kyiv = books.kyiv.filter((s) => s.name !== "Замовлення");
    const missing = readSources(books, 2026, 12).sheets.filter((s) => s.missing.length > 0);
    expect(missing).toEqual([{ sheet: "Київ / Замовлення", rows: 0, missing: ["(аркуша немає)"] }]);
  });
});

describe("план переносу", () => {
  it("бере київські номери з реєстру, а львівські ставить після них за датою (D25)", () => {
    const plan = december();
    expect(plan.beforeSince).toBe(1);
    expect(plan.orders.map((o) => [o.location, o.date, o.number])).toEqual([
      ["kyiv", "2026-12-01", 101],
      ["kyiv", "2026-12-02", 102],
      ["kyiv", "2026-12-08", 103],
      ["lviv", "2026-12-01", 104],
      ["lviv", "2026-12-03", 105],
    ]);
  });

  it("зіставляє номер за датою й клієнтом, коли кілограми в реєстрі інші", () => {
    const books = fakeBooks();
    const registry = books.kyiv.find((s) => s.name === "Замовлення")!;
    // Рядок реєстру №101: 50 кг стають 49.
    registry.matrix[2] = [101, "01.12.2026", 52, 49, "АА1", "Тест Кафе"];
    const plan = buildPlan(readSources(books, 2026, 12), { since: "2026-12-01" });
    expect(plan.orders[0]).toMatchObject({ number: 101, price: 75 });
    expect(plan.problems).toContainEqual(
      expect.objectContaining({ kind: "registry_number_kg_differs", detail: "101" }),
    );
    expect(plan.problems.map((p) => p.kind)).not.toContain("registry_without_details");
  });

  it("не переносить мовчки невідомий статус", () => {
    const errors = december().problems.filter((p) => p.level === "error");
    expect(errors).toEqual([
      expect.objectContaining({ kind: "order_status_unknown", detail: "Скасовано?" }),
    ]);
  });

  it("бере ціну з «розрахунків», далі ціну клієнта, далі прайс (D80, D281)", () => {
    const [first, second, planned, lviv] = december().orders;
    expect([first?.price, first?.priceSource]).toEqual([75, "sheet"]);
    // У АА2 ціна текстом: перша з неї стає базовою (D81).
    expect([second?.price, second?.priceSource]).toEqual([63, "client"]);
    expect([planned?.price, planned?.priceSource]).toEqual([80, "list"]);
    expect([lviv?.price, lviv?.priceSource]).toEqual([78, "sheet"]);
  });

  it("прайс 75 до 6 грудня і 80 з 7 грудня, без «2 мм»", () => {
    expect(listPrice("16mm", "2026-12-06")).toBe(75);
    expect(listPrice("16mm", "2026-12-07")).toBe(80);
    expect(listPrice("2mm", "2026-12-07")).toBeNull();
  });

  it("статуси, оплата й тара замовлень", () => {
    const [first, second, planned, lviv] = december().orders;
    // Готівка покрила 50 кг × 75: замовлення оплачене.
    expect(first).toMatchObject({
      status: "closed",
      paymentKind: "cash",
      cash: 3750,
      paid: true,
      boxTypeCode: "ours_long_46",
      boxCount: 2,
      boxOwnership: "ours",
      deliveryMethod: "pickup",
      kgToProduce: 52,
    });
    expect(second).toMatchObject({
      status: "closed",
      paymentKind: "fop",
      cash: null,
      paid: true,
      iceTypeCode: "16mm",
      boxTypeCode: LEGACY_BOX_TYPE,
      deliveryMethod: "np",
      npKind: "warehouse",
    });
    expect(second?.internalComment).toContain("Тара в таблиці: 50кг");
    expect(planned).toMatchObject({ status: "confirmed", kgToProduce: 30, paid: false });
    // Львівське число в «Оплаті» не вважаємо готівкою (D281).
    expect(lviv).toMatchObject({ cash: null, boxOwnership: "sold" });
    expect(lviv?.internalComment).toContain("Оплата в таблиці: 1170");
  });

  it("клієнти: свіжа ціна з «розрахунків», примітки, менеджер, коди двох міст", () => {
    const plan = december();
    const card = (code: string) => plan.cards.find((c) => c.code === code);

    expect(card("АА1")).toMatchObject({
      price: 75,
      manager: "Олексій",
      phones: ["+380501110001"],
      iceTypeCode: "16mm",
      address: { kind: "delivery", text: "Київ, вул. Вигадана 1" },
    });
    expect(card("АА2")).toMatchObject({ statusCode: "irrelevant", manager: "Влад" });
    expect(card("АА2")?.notes.join("\n")).toContain("63 від 100кг");
    expect(card("ЛВ1")).toMatchObject({
      statusCode: "warm",
      sourceCode: "instagram",
      iceTypeCode: null,
    });
    expect(card("ЛВ1")?.notes.join("\n")).toContain(
      "Наступна дія в таблиці: подзвонити, 2026-12-15",
    );
    // Той самий код у Львові в іншого клієнта: новий номер після найбільшого (D23).
    expect(card("АА3")).toMatchObject({ name: "Зовсім інший заклад" });
    expect(plan.orders.at(-1)?.clientCode).toBe("АА3");
    // Коду АА7 немає в списках: картка «уточнити».
    expect(card("АА7")).toMatchObject({ name: "Тест Новий" });
    expect(card("АА7")?.notes.join(" ")).toContain("Уточнити");
    expect(plan.problems.map((p) => p.kind)).toContain("price_differs");
  });

  it("борги боксів: «Box log» без повернених плюс «У клієнта» з замовлень (D84)", () => {
    expect(december().debts).toEqual([
      expect.objectContaining({
        clientCode: "АА2",
        boxTypeCode: "ours_small_19",
        count: 3,
        sinceDate: "2026-11-15",
      }),
      expect.objectContaining({
        clientCode: "АА1",
        boxTypeCode: "ours_long_46",
        count: 2,
        sinceDate: "2026-12-01",
      }),
    ]);
  });
});

describe("звіт", () => {
  it("у терміналі лише кількості, без назв і телефонів", () => {
    const source = data();
    const text = summaryLines(buildPlan(source, { since: "2026-12-01" }), source.sheets).join("\n");
    expect(text).toContain("2026-12 Київ: 3, 90 кг");
    expect(text).toContain("замовлень 5");
    for (const secret of ["Тест Кафе", "Зовсім інший", "0501110001", "380502220001"]) {
      expect(text).not.toContain(secret);
    }
  });

  it("маскує телефони й не дає значенню з таблиці стати формулою", () => {
    expect(maskPhones("дзвонити +38 (050) 111-00-01 після обіду")).toBe("дзвонити *** після обіду");
    const csv = problemsCsv([
      {
        level: "error",
        kind: "order_without_kg",
        sheet: "Київ / грудень",
        rowNumber: 3,
        detail: "=1+1;x",
      },
    ]);
    expect(csv).toContain(`не перенесено;замовлення без кілограмів;Київ / грудень;3;"'=1+1;x"`);
  });
});

describe("запобіжники прогону", () => {
  it("рівно один режим, --since лише датою і не для бойового", () => {
    expect(() => resolveRun({})).toThrow("один режим");
    expect(() => resolveRun({ check: true, rehearsal: true })).toThrow("один режим");
    expect(() => resolveRun({ check: true, since: "1 грудня" })).toThrow("--since");
    expect(() => resolveRun({ production: true, since: "2026-12-01" })).toThrow("всі замовлення");
    expect(resolveRun({ rehearsal: true, since: "2026-12-01" })).toEqual({
      mode: "rehearsal",
      since: "2026-12-01",
    });
  });

  it("репетиція лише на staging, бойовий лише на prod", () => {
    expect(() => assertEnvironment("rehearsal", "dev")).toThrow("APP_ENV=staging");
    expect(() => assertEnvironment("production", "staging")).toThrow("APP_ENV=prod");
    expect(() => assertEnvironment("check", "dev")).not.toThrow();
    expect(() => assertEnvironment("rehearsal", "staging")).not.toThrow();
  });

  it("після часткового імпорту лічильник 100000, інакше після найбільшого", () => {
    expect(nextNumberFor("rehearsal", "2026-12-01")).toBe(100_000);
    expect(nextNumberFor("rehearsal", undefined)).toBe("after_max");
    expect(nextNumberFor("production", undefined)).toBe("after_max");
  });

  it("бойовий прогін лише на файлах повної репетиції", () => {
    const checksums = { "kyiv.xlsx": "a" };
    const record = { checksums, since: null, finishedAt: "2026-12-10T00:00:00Z" };
    expect(() => assertRehearsed(null, checksums)).toThrow("Спершу повна репетиція");
    expect(() => assertRehearsed({ ...record, since: "2026-12-01" }, checksums)).toThrow(
      "часткова",
    );
    expect(() => assertRehearsed(record, { "kyiv.xlsx": "b" })).toThrow("kyiv.xlsx");
    expect(() => assertRehearsed(record, checksums)).not.toThrow();
  });
});
