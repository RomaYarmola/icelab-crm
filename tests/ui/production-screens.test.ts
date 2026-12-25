import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import ProductionCardView from "@/components/productionPage/ProductionCard";
import ProductionMobileTable from "@/components/productionPage/ProductionMobileTable";
import ProductionSummary from "@/components/productionPage/ProductionSummary";
import ProductionTable from "@/components/productionPage/ProductionTable";
import { checkTransition } from "@/server/order-rules";
import type { ProductionCard } from "@/server/production";

/**
 * Охоронні перевірки екрана виробництва (B6, PR 2): складений зі спільних цеглинок, дотримується
 * вимог ТЗ до цеху (шрифт від 16 px, кнопки від 44 px, статус словом, контраст), не має ні цін, ні
 * сум, а режим «на стіні» лише для перегляду й лише для старшого локації.
 */

const ROOT = process.cwd();
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

function sourceFiles(dir: string): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(join(ROOT, path)).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

const screenFiles = sourceFiles("src/components/productionPage");

describe("екран виробництва: правила оформлення", () => {
  it("кольори лише з токенів: жодного hex-кольору чи довільного кольору в класах", () => {
    for (const file of screenFiles) {
      const source = read(file);
      expect(source, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(source, file).not.toMatch(/\b(?:bg|text|border)-\[(?:#|rgb)/);
    }
  });

  it("шрифт від 16 px: немає text-xs, text-sm і розмірів у пікселях", () => {
    for (const file of screenFiles) {
      const source = read(file);
      expect(source, file).not.toMatch(/(?:^|[\s"'`:])text-(?:xs|sm)(?=[\s"'`])/);
      expect(source, file).not.toMatch(/text-\[\d+(?:\.\d+)?px\]/);
    }
  });

  it("без горизонтальної прокрутки і без власної плавності", () => {
    for (const file of screenFiles) {
      const source = read(file);
      expect(source, file).not.toContain("overflow-x-auto");
      expect(source, file).not.toMatch(/(?:^|[\s"'`:])(?:duration|ease)-[\w[\].]+/);
    }
  });

  it("великі розміри тексту (кг, режим «на стіні») беруться з токенів globals.css", () => {
    const css = read("src/app/globals.css");
    for (const token of ["--text-hero:", "--text-wall:", "--text-wall-title:"]) {
      expect(css, token).toContain(token);
    }
    const card = read("src/components/productionPage/ProductionCard.tsx");
    expect(card).toContain("text-hero");
    expect(card).toContain("text-wall");
  });

  it("головні кнопки цеху 60 px (як «на стіні» в дизайні), решта від 44 px", () => {
    expect(read("src/components/shared/buttons/buttonStyles.ts")).toContain('lg: "min-h-15');
    const actions = read("src/components/productionPage/ProductionCardActions.tsx");
    // У картці 60 px; у рядку вигляду «список» на комп'ютері невеликі (D318), область натискання 44 px.
    expect(actions).toContain('size={compact ? "sm" : "lg"}');
    // Стрілки днів теж не менші за 44 px: спільний PeriodNav з круглими кнопками size-11.
    expect(read("src/components/productionPage/ProductionDayNav.tsx")).toContain("<PeriodNav");
    expect(read("src/components/shared/buttons/buttonStyles.ts")).toContain(
      'size === "md" ? "size-11"',
    );
  });

  it("статус підписано словом, «Нове» теж слово, а не лише колір", () => {
    const card = read("src/components/productionPage/ProductionCard.tsx");
    expect(card).toContain("<StatusChip");
    expect(card).toContain("Нове");
  });
});

describe("екран виробництва: жодних цін і сум", () => {
  it("у компонентах немає форматування грошей, знака гривні й слів про ціну чи суму", () => {
    for (const file of screenFiles) {
      // Єдиний виняток: посилання «Готівка» для старшого локації на екран готівки (D70). Це адреса,
      // а не гроші на екрані цеху.
      const source = read(file).replace('href="/cash"', 'href="/more/…"');
      expect(source, file).not.toContain("formatMoney");
      expect(source, file).not.toContain("₴");
      expect(source, file).not.toMatch(/\b(?:price|amount|total|cash|payment)\w*\b/i);
      expect(source, file).not.toMatch(/(?:^|[^\p{L}])(?:ціна|ціни|ціну|сума|суми|оплат)/iu);
    }
  });

  it("сторінка бере дані лише з listProductionQueue, а не з картки замовлення", () => {
    const page = read("src/app/(app)/production/page.tsx");
    expect(page).toContain("listProductionQueue");
    expect(page).not.toContain("listOrders");
    expect(page).not.toContain("getOrder(");
  });

  it("розділ закрито за правами, а режим «на стіні» лише для старшого локації", () => {
    const page = read("src/app/(app)/production/page.tsx");
    expect(page).toContain('requirePageUser("production")');
    expect(page).toMatch(/canUseWall = isLead \|\| isOwner/);
    expect(page).toMatch(/params\.wall && canUseWall/);
    // Власник має права старшого (D363); менеджер лише читає; само при відкритті екрана день
    // запускається й «Нове» знімається лише в цеху й старшого.
    expect(page).toMatch(/isCell = isLead \|\| user\.role === "production"/);
    expect(page).toMatch(/canWork = isCell \|\| isOwner/);
    expect(page).toContain("canEdit={isLead || isOwner}");
    expect(page).toContain("canUseWall={canUseWall}");
    expect(page).not.toMatch(/manager/);
    const board = read("src/components/productionPage/ProductionBoard.tsx");
    expect(board).toContain("if (!isCell) return;");
    expect(board).toContain("canWork && !wall && newCount > 0");
  });
});

const card: ProductionCard = {
  id: "o1",
  number: 100123,
  locationId: "kyiv",
  locationName: "Київ",
  status: "packed",
  orderDate: "2026-12-22",
  clientCode: "АА19",
  clientName: "ТОВ Пекарня",
  iceTypeId: "ice-16",
  iceTypeName: "16 мм",
  kgSold: "20.000",
  kgToProduce: "22.000",
  iceLines: [],
  boxTypeName: null,
  boxCount: 2,
  boxLines: [{ name: "Довгий 46 л", count: 2 }],
  boxSales: [{ name: "Міні 9 л", count: 3 }],
  workshopProducts: [{ name: "Рідкий азот", qty: 10, unit: "кг" }],
  boxOwnership: "ours",
  deliveryMethod: "our_delivery",
  deliveryPlace: "вул. Садова, 4",
  timeWindow: "09:30-10:30",
  comment: "Подзвонити за годину",
  isNew: false,
  recipientName: "Марія",
  recipientPhone: "+380501234567",
  mapQuery: null,
  boxesNeeded: 2,
  boxesIssued: 1,
  settled: "full",
};

const noop = async () => ({ status: "idle" as const });
const actions = {
  transition: noop,
  updateOrder: noop,
  markAllSeen: noop,
  openScreen: async () => ({ status: "ok" as const, marked: 0 }),
};
const tableProps = (item: ProductionCard, highlighted = false) => ({
  cards: [item],
  isHighlighted: () => highlighted,
  onDismissNew: () => {},
  showLocation: false,
  canWork: true,
  canEdit: true,
  actions,
});

describe("екран виробництва: таблиця (D383, D387)", () => {
  const render = (item: ProductionCard, highlighted = false) =>
    renderToStaticMarkup(
      createElement(ProductionTable, {
        ...tableProps(item, highlighted),
        onDismissNew: undefined,
        wall: true,
      }),
    );

  it("колонки: кілограми, клієнт, доставка, тара й коментар; кг вирівняні праворуч", () => {
    const html = renderToStaticMarkup(
      createElement(ProductionTable, { ...tableProps(card), wall: false }),
    );
    const order = ["Виготовити", "Клієнт", "Доставка", "Тара й коментар", "Статус"];
    const places = order.map((title) => html.indexOf(`>${title}<`));
    expect(places.every((place) => place > 0)).toBe(true);
    expect([...places].sort((a, b) => a - b)).toEqual(places);
    expect(html).toMatch(/text-right[^"]*tabular-nums[^"]*min-w-18/);
  });

  it("телефон показує те саме, що й комп'ютер, з кнопкою й меню", () => {
    const item = { ...card, status: "confirmed" as const };
    for (const html of [
      renderToStaticMarkup(
        createElement(ProductionTable, { ...tableProps(item, true), wall: false }),
      ),
      renderToStaticMarkup(createElement(ProductionMobileTable, tableProps(item, true))),
    ]) {
      for (const text of [
        "ТОВ Пекарня",
        "АА19 · № 100123",
        "16 мм",
        "продано 20 кг",
        "09:30-10:30",
        "вул. Садова, 4",
        "Марія",
        'href="tel:',
        "Довгий 46 л × 2",
        "Рідкий азот: 10 кг",
        "Подзвонити за годину",
        "Гроші отримано",
        "Прибрати «Нове»",
        'name="to" value="packed"',
        "Ще дії",
        "Сканувати бокси",
      ])
        expect(html, text).toContain(text);
    }
  });

  it("на телефоні крок це галочка 44 px з підписом для читалок, мітки одним блоком (D404)", () => {
    const steps = [
      [{ status: "confirmed" }, "Запаковано"],
      [{ status: "packed" }, "Доставлено"],
      [{ status: "packed", deliveryMethod: "pickup" }, "Видано"],
    ] as const;
    for (const [patch, label] of steps) {
      const props = tableProps({ ...card, ...patch }, true);
      const phone = renderToStaticMarkup(createElement(ProductionMobileTable, props));
      const button = phone.match(/<button type="submit"[^>]*>/)?.[0] ?? "";
      expect(button).toContain(`aria-label="${label}"`);
      expect(button).toContain("size-11");
      expect(phone).toMatch(/Нове.*(?:Підтверджено|Запаковано).*Гроші отримано/s);
      // Комп'ютер і стіна далі мають кнопку зі словом.
      for (const wall of [false, true]) {
        const table = renderToStaticMarkup(createElement(ProductionTable, { ...props, wall }));
        expect(table).toContain(`<span>${label}</span></button>`);
      }
    }
  });

  it("показує все, що є на картці; з кнопок лише «Доставлено» (D392)", () => {
    const html = render(card);
    for (const text of [
      "ТОВ Пекарня",
      "АА19 · № 100123",
      "16 мм",
      "продано 20 кг",
      "09:30-10:30",
      "вул. Садова, 4",
      "Марія",
      "Довгий 46 л × 2",
      "Міні 9 л × 3",
      "Рідкий азот: 10 кг",
      "Бокси: 1 з 2",
      "Подзвонити за годину",
      "Запаковано",
      "Гроші отримано",
    ]) {
      expect(html, text).toContain(text);
    }
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html).toContain("Доставлено");
    expect(html).not.toContain("Нове");
    expect(render(card, true)).toContain("Нове");
  });

  it("кілька видів льоду окремими рядками; без льоду «0 кг» немає", () => {
    const line = { iceTypeId: "a", iceTypeName: "3 мм", kgSold: "5.000", kgToProduce: "5.000" };
    const several = render({
      ...card,
      iceLines: [line, { ...line, iceTypeId: "b", iceTypeName: "19 мм" }],
    });
    expect(several).toContain("3 мм");
    expect(several).toContain("19 мм");
    const none = render({
      ...card,
      iceTypeId: null,
      iceTypeName: null,
      kgSold: "0",
      kgToProduce: "0",
    });
    expect(none).not.toMatch(/>0<small/);
  });

  it("вибір вигляду на стіні окремий від звичайного екрана, типово картки", () => {
    const board = read("src/components/productionPage/ProductionBoard.tsx");
    expect(board).toContain('useListView("production-wall", "cards")');
    expect(board).toContain('views={["table", "cards"]}');
  });
});

describe("екран виробництва: «Видано» для самовивозу (D385)", () => {
  const pickup: ProductionCard = { ...card, deliveryMethod: "pickup" };
  const render = (
    item: ProductionCard,
    { canWork = true, canEdit = true, wall = false } = {},
  ): string[] => {
    const props = {
      card: item,
      highlighted: false,
      canWork,
      canEdit,
      showLocation: false,
      actions,
    };
    const views = [renderToStaticMarkup(createElement(ProductionCardView, { ...props, wall }))];
    const table = { ...tableProps(item), canWork, canEdit };
    views.push(renderToStaticMarkup(createElement(ProductionTable, { ...table, wall })));
    if (!wall) views.push(renderToStaticMarkup(createElement(ProductionMobileTable, table)));
    return views;
  };

  it("запакований самовивіз видають одним дотиком у таблиці й у картці", () => {
    for (const html of render(pickup)) {
      expect(html).toContain("Видано");
      expect(html).toContain('name="to" value="shipped"');
    }
  });

  it("запакована власна доставка має «Доставлено», і на стіні теж (D392)", () => {
    const delivery: ProductionCard = { ...card, deliveryMethod: "our_delivery" };
    for (const html of [...render(delivery), ...render(delivery, { wall: true })]) {
      expect(html).toContain("Доставлено");
      expect(html).not.toContain("Видано");
      expect(html).toContain('name="to" value="shipped"');
    }
    for (const html of [
      ...render({ ...delivery, status: "confirmed" }),
      ...render(delivery, { canEdit: false }),
    ])
      expect(html).not.toContain('value="shipped"');
  });

  it("немає для Нової Пошти, автобуса, незапакованого, цеху й менеджера", () => {
    const hidden = [
      ...render({ ...card, deliveryMethod: "bus" }),
      ...render({ ...card, deliveryMethod: "np" }),
      ...render({ ...pickup, status: "confirmed" }),
      ...render(pickup, { canEdit: false }),
      ...render(pickup, { canWork: false, canEdit: false }),
    ];
    for (const html of hidden) expect(html).not.toContain('value="shipped"');
  });

  it("на стіні є «Запаковано» й «Видано», у таблиці й у картках, але не меню «⋯» (D388)", () => {
    for (const html of render({ ...pickup, status: "confirmed" }, { wall: true })) {
      expect(html).toContain('name="to" value="packed"');
      expect(html).not.toContain("Ще дії");
    }
    for (const html of render(pickup, { wall: true }))
      expect(html).toContain('name="to" value="shipped"');
    for (const html of render(pickup, { wall: true, canWork: false, canEdit: false }))
      expect(html).not.toContain('name="to"');
  });

  it("кнопку бачать саме ті ролі, яким сервер дозволяє цей крок", () => {
    for (const role of ["owner", "location_lead"] as const)
      expect(checkTransition("packed", "shipped", role)).toMatchObject({
        ok: true,
        needsNote: false,
      });
    expect(checkTransition("packed", "shipped", "production").ok).toBe(false);
  });
});

describe("екран виробництва: живе оновлення і режим «на стіні»", () => {
  it("канал Realtime слухає лише порожній сигнал, дані не читає", () => {
    const hook = read("src/components/productionPage/useProductionLive.ts");
    expect(hook).toContain("RealtimeClient");
    expect(hook).toContain('"broadcast"');
    // Браузер не звертається до таблиць: жодного запиту до бази чи PostgREST.
    expect(hook).not.toContain("postgres_changes");
    expect(hook).not.toContain(".from(");
    expect(hook).toContain("router.refresh");
  });

  it("є запасне опитування: рідше при живому каналі, частіше без нього, не при прихованій вкладці", () => {
    const hook = read("src/components/productionPage/useProductionLive.ts");
    expect(hook).toContain("liveIntervalMs");
    expect(hook).toContain("fallbackIntervalMs");
    expect(hook).toContain('visibilityState === "visible"');
    const constants = read("src/constants/production.ts");
    expect(constants).toMatch(/liveIntervalMs:\s*45_000/);
    expect(constants).toMatch(/fallbackIntervalMs:\s*15_000/);
  });

  it("екран не гасне: Screen Wake Lock із поверненням при поверненні на вкладку", () => {
    const lock = read("src/components/productionPage/useWakeLock.ts");
    expect(lock).toContain("navigator.wakeLock.request");
    expect(lock).toContain("visibilitychange");
  });

  it("звук вимкнено за замовчуванням і вмикається дотиком; налаштування пристрою в localStorage", () => {
    const settings = read("src/components/productionPage/deviceSettings.ts");
    expect(settings).toContain("localStorage");
    expect(settings).toContain("() => false");
    const toggles = read("src/components/productionPage/DeviceToggles.tsx");
    expect(toggles).toContain("playAlertSound");
  });

  it("режим «на стіні» лежить над шапкою й меню, але під банером «Немає зв'язку»", () => {
    const content = read("src/components/productionPage/ProductionPageContent.tsx");
    expect(content).toContain("fixed inset-0 z-45");
    expect(read("src/components/shared/navigation/BottomNav.tsx")).toContain("z-40");
    expect(read("src/components/shared/notification/OfflineNotification.tsx")).toContain("z-50");
  });
});

describe("екран виробництва: підсумок дня", () => {
  it("день лише із замовленнями без льоду: плиток немає, а «не запаковано» видно", () => {
    const summary = { byIce: [], notPacked: 1 };
    const html = renderToStaticMarkup(createElement(ProductionSummary, { summary }));
    expect(html).toContain("Ще не запаковано: 1");
    expect(html).not.toContain(" кг");
    const empty = { byIce: [], notPacked: 0 };
    expect(renderToStaticMarkup(createElement(ProductionSummary, { summary: empty }))).toBe("");
  });
});
