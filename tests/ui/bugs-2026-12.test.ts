import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type ComponentProps, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import Disclosure from "@/components/shared/disclosure/Disclosure";
import ListBackLink from "@/components/shared/links/ListBackLink";
import Notification from "@/components/shared/notification/Notification";
import { emptyOrdersTitle } from "@/utils/orderListParams";

/**
 * Охоронні перевірки виправлень із ручного тестування (docs/testing/bugs-2026-12.md), які видно лише
 * в компонентах: серверну частину перевіряють тести в tests/server.
 */

const ROOT = process.cwd();
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

describe("ручне тестування 12.2026: екрани", () => {
  it("№2: у чернетці без зафіксованої ціни клієнта можна змінити, і ціна перераховується", () => {
    const form = read("src/components/ordersPage/OrderForm.tsx");
    expect(form).toMatch(
      /canPickClient\s*=\s*isCreate \|\| \(policy\.core === "free" && policy\.price === "free"\)/,
    );
    expect(form).toContain("{canPickClient ? (");
    expect(form).toContain("(isCreate || clientChanged)");
  });

  it("№3: на картці бокса є кнопки «Втрачено / Знайдено / Списати» з підтвердженням", () => {
    const card = read("src/components/boxesPage/BoxCardContent.tsx");
    expect(card).toContain("BoxStatusForm");
    expect(card).toContain("statusActions");
    const form = read("src/components/boxesPage/BoxStatusForm.tsx");
    expect(form).toContain("retire");
    expect(form).toMatch(/не можна|скасувати/i);
    const page = read("src/app/(app)/boxes/[code]/page.tsx");
    expect(page).toContain("canDoBoxAction");
  });

  it("№3: сканер має третій режим «Знайдено»", () => {
    const scanner = read("src/components/boxesPage/BoxScanner.tsx");
    expect(scanner).toContain('find: "Знайдено"');
    // Три кнопки за шириною підпису з перенесенням: у рівні третини «Повернення» на телефоні не влазить.
    // Спільний ChoiceGroup розміру lg: «таблетки» з перенесенням, кожна за шириною підпису (D317).
    expect(scanner).toContain('size="lg"');
    const choice = read("src/components/shared/customizedInput/ChoiceGroup.tsx");
    expect(choice).toContain("flex flex-wrap gap-2");
    expect(choice).toContain('size === "lg" && "flex-auto"');
    expect(choice).toContain("min-h-13");
  });

  it("№7: при невідомому коді сканер пропонує створити бокси (лише тим, кому можна)", () => {
    const scanner = read("src/components/boxesPage/BoxScanner.tsx");
    expect(scanner).toContain("canCreateBoxes && entry.message === BOX_NOT_FOUND");
    expect(scanner).toContain('href="/boxes/new"');
    const route = read("src/app/api/boxes/orders/route.ts");
    expect(route).toMatch(
      /canCreateBoxes = user\.role === "owner" \|\| user\.role === "location_lead"/,
    );
  });

  it("№9: список вибору після помилки сервера повертає введене значення, а не перше", () => {
    const select = read("src/components/shared/customizedSelect/CustomizedSelect.tsx");
    expect(select).toContain("data-initial={initial}");
    expect(select).toContain("hiddenRef.current?.dataset.initial");
    expect(select).toMatch(/setTimeout\(/);
  });

  it("№10: позначка «адреса потребує уточнення» є і при зміні, і переживає скидання форми", () => {
    const form = read("src/components/ordersPage/OrderForm.tsx");
    expect(form).toContain("{isNp && !addressId && needsNpAddress ? (");
    expect(form).toContain("defaultChecked={npAddressPending}");
    expect(form).toContain("required={needsNpPhone}");
    // Прибрану адресу надсилаємо навіть тоді, коли списку адрес на екрані немає.
    expect(form).toContain('{clearsAddress ? <input type="hidden" name="addressId" value="" />');
  });

  it("Н6: «Замовлення створено як чернетку» лише поки воно чернетка", () => {
    const card = read("src/components/ordersPage/OrderCardContent.tsx");
    expect(card).toContain('notice === "created" && order.status === "draft"');
  });

  it("Н2: заголовок порожнього списку замовлень за вибраним періодом", () => {
    const one = { dateFrom: "2026-12-04", dateTo: "2026-12-04" };
    expect(emptyOrdersTitle({ day: "today", ...one })).toBe("Замовлень на цей день немає");
    expect(emptyOrdersTitle({ day: "range", ...one })).toBe("Замовлень на цей день немає");
    expect(emptyOrdersTitle({ day: "week", dateFrom: "2026-11-30", dateTo: "2026-12-06" })).toBe(
      "Замовлень за цей тиждень немає",
    );
    expect(emptyOrdersTitle({ day: "range", dateFrom: "2026-12-01", dateTo: "2026-12-10" })).toBe(
      "Замовлень за цей період немає",
    );
    const page = read("src/components/ordersPage/OrdersPageContent.tsx");
    expect(page).toContain("title={emptyOrdersTitle(filters)}");
  });

  it("Н3: посилання мають область натискання від 44 px (Chip.tsx не змінюємо, D257)", () => {
    expect(read("src/components/ordersPage/ClientPicker.tsx")).toMatch(
      /<MainLink[^>]*className="[^"]*min-h-11/,
    );
    // Запис журналу веде на замовлення всім рядком (D318): посилання розтягнуте на рядок від 64 px.
    expect(read("src/components/auditPage/AuditEntryCard.tsx")).toContain("href={showSubject");
    expect(read("src/components/shared/rowList/RowItem.tsx")).toContain(
      "after:absolute after:inset-0",
    );
    // Місяці перемикають круглі стрілки 44 px спільного PeriodNav (D313).
    expect(read("src/components/financePage/MonthNav.tsx")).toContain("<PeriodNav");
    expect(read("src/components/shared/navigation/PeriodNav.tsx")).toContain(
      'getIconButtonClassName({ variant: "outline" })',
    );
  });

  it("Н5: липка шапка не закриває поле, до якого прокручує браузер", () => {
    expect(read("src/app/globals.css")).toMatch(/scroll-padding-top:\s*calc\(4rem/);
  });

  it("Н8: після зміни ціни картка не пише «зафіксовано при підтвердженні»", () => {
    const list = read("src/components/ordersPage/OrderItemsList.tsx");
    expect(list).toContain("Чинна ціна після зміни");
    expect(list).toMatch(/priceChanges && priceChanges\.length > 0\s*\?\s*`Чинна ціна/);
  });

  it("Н10: помилки рядків виписки без подвійної крапки", () => {
    const tab = read("src/components/paymentsPage/ImportTab.tsx");
    expect(tab).toContain('item.message.replace(/\\.$/, "")');
  });

  it("П6: вміст Notification лежить не в абзаці, тож списки всередині не ламають гідратацію", () => {
    const html = renderToStaticMarkup(
      createElement(Notification, null, createElement("ul", null, createElement("li", null, "x"))),
    );
    expect(html).toContain("<div><ul><li>x</li></ul></div>");
    expect(html).not.toContain("<p>");
  });

  it("«Змінити» клієнта в замовленні без вибору надсилає порожнє поле", () => {
    const form = read("src/components/ordersPage/OrderForm.tsx");
    expect(form).toContain('<input type="hidden" name="clientId" value="" />');
    expect(form).toContain("if (isCreate || !next || next.id === fieldsClientId) return;");
  });

  it("стрілка закритого блока всередині відкритого не розвертається", () => {
    const inner = { summary: "Стаття", children: "суми" };
    const outer = {
      summary: "Усі статті",
      defaultOpen: true,
      children: createElement(Disclosure, inner),
    };
    const html = renderToStaticMarkup(createElement(Disclosure, outer));
    // Правило прив'язане до власного <details>, а не до будь-якого відкритого предка.
    expect(html).not.toContain("group-open:");
    expect(html.match(/\[details\[open\]&gt;summary&gt;&amp;\]:rotate-180/g)).toHaveLength(2);
  });
});

describe("повернення на список із картки зберігає фільтри", () => {
  it("«назад» на сервері веде на звичайний список, у браузері його замінює запам'ятований", () => {
    // Назва передається другим аргументом, тип властивостей її не вимагає.
    const backLink = (list: "orders" | "clients", label: string) =>
      renderToStaticMarkup(
        createElement(ListBackLink, { list } as ComponentProps<typeof ListBackLink>, label),
      );
    expect(backLink("orders", "Замовлення")).toContain('href="/orders"');
    expect(backLink("clients", "Клієнти")).toContain('href="/clients"');
  });

  it("картки замовлення й клієнта та форма нового замовлення не ведуть на список напряму", () => {
    for (const file of [
      "src/components/ordersPage/OrderCardContent.tsx",
      "src/components/clientsPage/ClientCardContent.tsx",
    ]) {
      const source = read(file);
      expect(source, file).toContain("<ListBackLink");
      expect(source, file).not.toMatch(/<BackLink href="\/(?:orders|clients)"/);
    }
    expect(read("src/components/ordersPage/OrderFormContent.tsx")).toContain(
      '<ListBackLink list="orders">',
    );
  });

  it("списки замовлень і клієнтів запам'ятовують свої фільтри", () => {
    expect(read("src/app/(app)/orders/page.tsx")).toContain('<RememberList list="orders" />');
    expect(read("src/app/(app)/clients/page.tsx")).toContain('<RememberList list="clients" />');
  });
});
