import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixedAmountsOn, fixedHistory, fixedRowOn } from "@/server/finance/expense-rules";
import {
  addCategory,
  addExpense,
  deleteCategory,
  deleteExpense,
  deleteFixedAmount,
  getFixedPage,
  getVariablePage,
  setFixedAmounts,
  updateCategory,
  updateExpense,
} from "@/server/finance/expenses";
import { closeMonth, getMonthReport, setUsdRate } from "@/server/finance/month";
import { ForbiddenError } from "@/server/guards";
import { type OrderTestContext, setupOrderTests } from "./order-helpers";

const TODAY = "2026-12-21";

describe("правила постійних сум (D373)", () => {
  const row = (validFrom: string, kopecks: number, locationId: string | null = null) => ({
    categoryId: "c",
    locationId,
    validFrom,
    kopecks,
  });
  const rows = [row("2026-10-01", 100), row("2026-12-01", 300), row("2026-12-01", 200)];

  it("сума діє з місяця й далі; з двох на той самий місяць діє внесена пізніше", () => {
    const on = (day: string) => fixedRowOn(rows, rows[0]!, day)?.kopecks ?? null;
    expect([on("2026-09-01"), on("2026-11-01"), on("2026-12-01"), on("2027-06-01")]).toEqual([
      null,
      100,
      200,
      200,
    ]);
  });

  it("нуль припиняє витрату, міста рахуються окремо", () => {
    const all = [...rows, row("2026-10-01", 50, "k"), row("2027-01-01", 0)];
    expect(fixedAmountsOn(all, "2026-12-01").map((r) => r.kopecks)).toEqual([200, 50]);
    expect(fixedAmountsOn(all, "2027-01-01").map((r) => r.kopecks)).toEqual([50]);
  });

  it("історія: нові зверху, «було» це сума, що діяла до внесення", () => {
    expect(fixedHistory(rows).map((r) => [r.previousKopecks, r.kopecks])).toEqual([
      [300, 200],
      [100, 300],
      [null, 100],
    ]);
  });
});

describe("змінні й постійні витрати: серверні функції (D373)", () => {
  let t: OrderTestContext;
  const ids = new Map<string, string>();

  beforeAll(async () => {
    t = await setupOrderTests();
    const page = await getFixedPage(t.db, t.users.owner, { today: TODAY });
    for (const category of page.categories) ids.set(category.name, category.id);
  });
  afterAll(async () => {
    await t.ctx.client.close();
  });

  const variable = (month?: string) =>
    getVariablePage(t.db, t.users.owner, { month, today: TODAY });
  const fixed = (month?: string) => getFixedPage(t.db, t.users.owner, { month, today: TODAY });
  const common = async (month: string) =>
    (await getMonthReport(t.db, t.users.owner, { month, today: TODAY })).report.columns.at(-1)!;
  const entry = (over: Partial<Parameters<typeof addExpense>[2]> = {}) => ({
    spentOn: "2026-12-10",
    categoryId: ids.get("Паливо")!,
    locationId: null,
    amount: "100",
    note: "",
    ...over,
  });
  const add = (over = {}) => addExpense(t.db, t.users.owner, entry(over), TODAY);
  const setFixed = ({
    categoryId = ids.get("Зарплати й премії")!,
    locationId = null as string | null,
    month = "2026-10",
    amount = "50000",
    reason = "",
  } = {}) =>
    setFixedAmounts(
      t.db,
      t.users.owner,
      { categoryId, month, reason, changes: [{ locationId, amount }] },
      TODAY,
    );

  it("поділ статей за таблицею замовника", async () => {
    const { categories } = await variable();
    expect(categories.filter((c) => c.isFixed).map((c) => c.name)).toEqual([
      "Зарплати й премії",
      "Бухгалтер",
      "Податки",
      "Оренда бочки",
      "Інтернет",
      "GPS",
      "1С і каса",
      "Реклама",
    ]);
  });

  it("бачить і змінює лише власник", async () => {
    for (const actor of [t.users.manager, t.users.accountant, t.users.location_lead]) {
      for (const attempt of [
        getVariablePage(t.db, actor),
        getFixedPage(t.db, actor),
        addExpense(t.db, actor, entry(), TODAY),
        deleteExpense(t.db, actor, ids.get("Паливо")!),
        deleteFixedAmount(t.db, actor, ids.get("Паливо")!),
        deleteCategory(t.db, actor, ids.get("GPS")!),
        addCategory(t.db, actor, { name: "Х", kind: "expense", isFixed: false }),
      ]) {
        await expect(attempt).rejects.toBeInstanceOf(ForbiddenError);
      }
    }
  });

  it("змінні: кілька записів на статтю з датою й коментарем, сума входить у звіт", async () => {
    await add({ note: "  Заправка буса " });
    await add({ spentOn: "2026-12-15", amount: "250,50" });
    await add({ spentOn: "2026-11-30", amount: "70" });
    const page = await variable("2026-12");
    expect(page.entries.map((e) => [e.spentOn, e.amount, e.note])).toEqual([
      ["2026-12-15", "250.50", null],
      ["2026-12-10", "100.00", "Заправка буса"],
    ]);
    expect(page.expenses).toBe(35_050);
    expect((await common("2026-12")).expenses).toEqual([
      { label: "Паливо", kopecks: 35_050, isFixed: false },
    ]);
  });

  it("змінні: перевіряються дата, сума й стаття", async () => {
    await expect(add({ spentOn: "2026-12-22" })).rejects.toThrow("в майбутньому");
    await expect(add({ spentOn: "" })).rejects.toThrow("Вкажіть дату");
    for (const amount of ["", "0", "-5", "абв", "0,001"]) {
      await expect(add({ amount })).rejects.toThrow("більшу за нуль");
    }
    await expect(add({ categoryId: "" })).rejects.toThrow("Оберіть статтю");
    await expect(add({ categoryId: ids.get("Бухгалтер")! })).rejects.toThrow("постійна");
  });

  it("запис можна перенести в інший місяць і видалити", async () => {
    const [last] = (await variable("2026-12")).entries;
    await updateExpense(
      t.db,
      t.users.owner,
      last!.id,
      entry({ spentOn: "2026-11-02", amount: "300", note: "Виправлено" }),
      TODAY,
    );
    expect((await variable("2026-12")).expenses).toBe(10_000);
    expect((await variable("2026-11")).expenses).toBe(37_000);
    await deleteExpense(t.db, t.users.owner, last!.id);
    expect((await variable("2026-11")).expenses).toBe(7_000);
    await expect(deleteExpense(t.db, t.users.owner, last!.id)).rejects.toThrow("не знайдено");
  });

  it("постійна сума сама переходить у наступні місяці й входить у звіт", async () => {
    await setFixed();
    expect((await fixed("2026-09")).expenses).toBe(0);
    for (const month of ["2026-10", "2026-11", "2026-12"]) {
      expect((await fixed(month)).expenses).toBe(5_000_000);
      expect((await common(month)).expenses[0]).toEqual({
        label: "Зарплати й премії",
        kopecks: 5_000_000,
        isFixed: true,
      });
    }
  });

  it("зміна потребує причини, не чіпає минулі місяці й лишається в історії", async () => {
    const change = { month: "2026-12", amount: "60000" };
    await expect(setFixed(change)).rejects.toThrow("причину");
    await expect(setFixed({ ...change, reason: "   " })).rejects.toThrow("причину");
    await expect(setFixed({ month: "2026-12", reason: "те саме" })).rejects.toThrow("вже діє");
    await setFixed({ ...change, reason: "Новий працівник" });
    expect((await fixed("2026-11")).expenses).toBe(5_000_000);
    const page = await fixed("2026-12");
    expect(page.expenses).toBe(6_000_000);
    const item = page.items.find((i) => i.category.name === "Зарплати й премії")!;
    expect(item.history).toMatchObject([
      { month: "2026-12", previous: "50000.00", amount: "60000.00", reason: "Новий працівник" },
      { month: "2026-10", previous: null, amount: "50000.00", reason: null },
    ]);
    expect(item.history[0]!.author).not.toBeNull();
    // Перша сума іншого міста причини не потребує.
    await setFixed({ locationId: t.location, amount: "1000", month: "2026-12" });
    expect((await fixed("2026-12")).expenses).toBe(6_100_000);
  });

  it("у закритий місяць і до нього змін не вносимо; закриті цифри лишаються", async () => {
    await setUsdRate(t.db, t.users.owner, { month: "2026-11", usdRate: 42 });
    await closeMonth(t.db, t.users.owner, { month: "2026-11" }, TODAY);
    await expect(setFixed({ month: "2026-11", amount: "1", reason: "х" })).rejects.toThrow(
      "Місяць закрито",
    );
    await expect(setFixed({ month: "2026-10", amount: "1", reason: "х" })).rejects.toThrow(
      "Листопад 2026 закрито",
    );
    await expect(add({ spentOn: "2026-11-05" })).rejects.toThrow("Місяць закрито");
    expect((await fixed()).months).toEqual(["2027-03", "2027-02", "2027-01", "2026-12"]);
  });

  it("стаття: повтор назви відхиляється; переведена у змінні зупиняється з поточного місяця", async () => {
    const input = { name: "Охорона", kind: "expense" as const, isFixed: true };
    await addCategory(t.db, t.users.owner, input);
    await expect(addCategory(t.db, t.users.owner, { ...input, name: "охорона" })).rejects.toThrow(
      "вже є",
    );
    const id = (await fixed()).categories.find((c) => c.name === "Охорона")!.id;
    await setFixed({ categoryId: id, month: "2026-12", amount: "700" });
    await setFixed({ categoryId: id, month: "2027-02", amount: "900", reason: "План" });
    await updateCategory(
      t.db,
      t.users.owner,
      { id, name: "Охорона", isFixed: false, isActive: true },
      TODAY,
    );
    expect((await fixed()).items.some((i) => i.category.id === id)).toBe(false);
    const later = await getFixedPage(t.db, t.users.owner, {
      month: "2027-03",
      today: "2027-03-01",
    });
    expect(later.items.some((i) => i.category.id === id)).toBe(false);
    await add({ categoryId: id, amount: "15" });
    // Повернута в постійні стаття починає з нуля, історія на місці.
    await updateCategory(
      t.db,
      t.users.owner,
      { id, name: "Охорона", isFixed: true, isActive: true },
      TODAY,
    );
    const item = (await fixed()).items.find((i) => i.category.id === id)!;
    expect(item.total).toBe(0);
    expect(item.history).toHaveLength(4);
  });

  it("кілька міст однією зміною; порожня сума прибирає витрату з міста (D397)", async () => {
    const categoryId = ids.get("Інтернет")!;
    const save = (changes: { locationId: string | null; amount: string }[], reason = "") =>
      setFixedAmounts(
        t.db,
        t.users.owner,
        { categoryId, month: "2026-12", reason, changes },
        TODAY,
      );
    const total = async () =>
      (await fixed()).items.find((i) => i.category.id === categoryId)!.total;
    await expect(save([])).rejects.toThrow("хоча б одну");
    await expect(save([{ locationId: null, amount: "" }])).rejects.toThrow("вже діє");
    await save([
      { locationId: t.location, amount: "667" },
      { locationId: null, amount: "667" },
    ]);
    expect(await total()).toBe(133_400);
    // Одна з двох змін без причини: не зберігається жодна.
    await expect(save([{ locationId: t.location, amount: "" }])).rejects.toThrow("причину");
    await save(
      [
        { locationId: t.location, amount: "" },
        { locationId: null, amount: "1000" },
      ],
      "Один договір на обидва міста",
    );
    expect(await total()).toBe(100_000);
  });

  it("помилкову суму можна видалити: діє попередня; закриті місяці не чіпаємо (D397)", async () => {
    const categoryId = ids.get("Зарплати й премії")!;
    const item = async () => (await fixed()).items.find((i) => i.category.id === categoryId)!;
    const before = await item();
    const wrong = before.history.find((h) => h.amount === "60000.00")!;
    const old = before.history.find((h) => h.month === "2026-10")!;
    expect([wrong.canDelete, old.canDelete]).toEqual([true, false]);
    await deleteFixedAmount(t.db, t.users.owner, wrong.id);
    expect((await item()).total).toBe(before.total - 1_000_000);
    await expect(deleteFixedAmount(t.db, t.users.owner, wrong.id)).rejects.toThrow("не знайдено");
    await expect(deleteFixedAmount(t.db, t.users.owner, old.id)).rejects.toThrow("закрито");
  });

  it("статтю можна перейменувати, а без записів і видалити (D397)", async () => {
    const id = ids.get("GPS")!;
    const rename = (name: string) =>
      updateCategory(t.db, t.users.owner, { id, name, isFixed: true, isActive: true }, TODAY);
    await expect(rename("інтернет")).rejects.toThrow("вже є");
    await expect(rename("  ")).rejects.toThrow("Вкажіть назву");
    await rename("gps");
    await rename("Трекери авто");
    const category = async () => (await fixed()).categories.find((c) => c.id === id);
    expect(await category()).toMatchObject({ name: "Трекери авто", isUsed: false });
    await setFixed({ categoryId: id, month: "2026-12", amount: "300" });
    expect((await category())!.isUsed).toBe(true);
    await expect(deleteCategory(t.db, t.users.owner, id)).rejects.toThrow("вже є суми");
    const [change] = (await fixed()).items.find((i) => i.category.id === id)!.history;
    await deleteFixedAmount(t.db, t.users.owner, change!.id);
    await deleteCategory(t.db, t.users.owner, id);
    expect(await category()).toBeUndefined();
    // Стаття із записами змінних витрат теж лишається.
    await expect(deleteCategory(t.db, t.users.owner, ids.get("Паливо")!)).rejects.toThrow(
      "вже є суми",
    );
  });
});
