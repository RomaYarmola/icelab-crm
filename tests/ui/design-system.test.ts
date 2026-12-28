import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Охоронні перевірки єдиної системи оформлення (рішення D37, новий дизайн D309–D314): плавність,
 * шрифт, фокус і курсор живуть в одному місці, `src/app/globals.css`. Якщо хтось пропише швидкість
 * чи криву прямо в компоненті, ефект перестане бути єдиним, і тест це покаже.
 */

const ROOT = process.cwd();
const css = readFileSync(join(ROOT, "src/app/globals.css"), "utf8");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

describe("єдина плавність", () => {
  it("швидкість і крива задані токенами в globals.css", () => {
    expect(css).toMatch(/--transition-duration:\s*200ms/);
    expect(css).toMatch(/--transition-easing:\s*cubic-bezier\(0\.22, 1, 0\.36, 1\)/);
    expect(css).toMatch(/--default-transition-duration:\s*var\(--transition-duration\)/);
    expect(css).toMatch(/--default-transition-timing-function:\s*var\(--transition-easing\)/);
  });

  it("для тих, хто вимкнув анімації, плавність зводиться до нуля", () => {
    expect(css).toMatch(
      /prefers-reduced-motion: reduce\)\s*{\s*:root\s*{\s*--transition-duration:\s*0\.01ms/,
    );
  });

  it("компоненти не задають швидкість чи криву самі (duration-*, ease-*)", () => {
    const offenders = sourceFiles(join(ROOT, "src"))
      .filter((file) =>
        /(?:^|[\s"'`:])(?:duration|ease)-[\w[\].]+/.test(readFileSync(file, "utf8")),
      )
      .map((file) => file.replace(`${ROOT}/`, ""));
    expect(offenders).toEqual([]);
  });
});

describe("курсор і фокус", () => {
  it("кнопки, посилання й інші клікабельні елементи отримують курсор pointer", () => {
    for (const selector of [
      "a[href]",
      "button:not(:disabled)",
      '[role="button"]',
      "summary",
      "select:not(:disabled)",
    ]) {
      expect(css, selector).toContain(selector);
    }
    expect(css).toMatch(/cursor:\s*pointer/);
  });

  it("поле вводу в фокусі міняє колір власної рамки на акцентний, без додаткового контуру", () => {
    // Контур фокуса для полів вимкнено глобально, а рамку перефарбовує сам компонент поля.
    expect(css).toMatch(/textarea,\s*select\s*\):focus-visible\s*{\s*outline-color:\s*transparent/);
    const input = readFileSync(
      join(ROOT, "src/components/shared/customizedInput/fieldStyles.ts"),
      "utf8",
    );
    expect(input).toContain("focus:border-blue");
  });

  it("у фокусі поле має ще й м'яку тінь з токена, а для помилки червону", () => {
    // Рамка і тінь мають один і той самий колір: токен --color-blue-focus.
    expect(css).toMatch(/--color-blue-focus:\s*rgb\(18 86 163/);
    expect(css).toMatch(/--shadow-focus:\s*0 0 0 3px var\(--color-blue-focus\)/);
    expect(css).toMatch(/--shadow-focus-error:\s*0 0 0 3px rgb\(209 67 67/);
    const input = readFileSync(
      join(ROOT, "src/components/shared/customizedInput/fieldStyles.ts"),
      "utf8",
    );
    expect(input).toContain("focus:shadow-focus");
    expect(input).toContain("focus:shadow-focus-error");
  });

  it("на сенсорних екранах текст поля 16 px, дрібніший лише для миші (D409)", () => {
    expect(css).toMatch(/--fs-field:\s*1rem/);
    expect(css).toMatch(
      /\(min-width: 48rem\) and \(pointer: fine\)\s*{\s*:root\s*{\s*--fs-field:\s*var\(--fs-body\)/,
    );
    expect(css.match(/--fs-field:/g)).toHaveLength(2);
  });

  it("поле пароля має кнопку «показати / сховати» всередині поля", () => {
    const input = readFileSync(
      join(ROOT, "src/components/shared/customizedInput/CustomizedInput.tsx"),
      "utf8",
    );
    expect(input).toContain('type === "password"');
    expect(input).toContain("Показати пароль");
    expect(input).toContain("Сховати пароль");
    // Значки змінюються плавно (IconSwitch), а не стрибком.
    expect(input).toContain("IconSwitch");
  });

  it("нижнє меню: пункти ділять ширину порівну, активний позначає «таблетка» під значком (D313)", () => {
    const styles = readFileSync(
      join(ROOT, "src/components/shared/navigation/navItemStyles.ts"),
      "utf8",
    );
    const item = readFileSync(join(ROOT, "src/components/shared/navigation/NavItem.tsx"), "utf8");
    expect(styles).toMatch(/barItemClassName[\s\S]*flex-1/);
    expect(styles).toMatch(/barPillClassName[\s\S]*bg-blue-tint/);
    expect(item).toContain("barPillClassName(isActive)");
  });

  it("усі списки в попапах мають один вигляд пункту меню з галочкою справа", () => {
    const styles = readFileSync(
      join(ROOT, "src/components/shared/navigation/navItemStyles.ts"),
      "utf8",
    );
    expect(styles).toMatch(/export const popupItemClassName/);
    const action = readFileSync(
      join(ROOT, "src/components/shared/navigation/NavAction.tsx"),
      "utf8",
    );
    expect(action).toContain('variant = "popup"');
    expect(action).toContain("isChecked");
    // Список вибору в полі форми й вибір локації беруть саме цей пункт, без власних стилів.
    for (const file of ["customizedSelect/CustomizedSelect.tsx", "header/LocationSelect.tsx"]) {
      const source = readFileSync(join(ROOT, "src/components/shared", file), "utf8");
      expect(source, file).toContain("isChecked={isSelected}");
      expect(source, file).not.toContain("TickIcon");
    }
  });

  it("на ширшому екрані (від sm) усі розділи в нижньому меню, а «Ще» зникає", () => {
    const bar = readFileSync(join(ROOT, "src/components/shared/navigation/BottomNav.tsx"), "utf8");
    expect(bar).toContain("hidden min-w-0 flex-1 sm:flex");
    expect(bar).toContain("flex min-w-0 flex-1 sm:hidden");
    // Профіль і вихід на ширшому екрані доступні з мітки користувача в шапці.
    const header = readFileSync(join(ROOT, "src/components/shared/header/Header.tsx"), "utf8");
    expect(header).toContain("hidden sm:block lg:hidden");
    const shell = readFileSync(join(ROOT, "src/components/shared/layout/AppShell.tsx"), "utf8");
    expect(shell).toContain("<UserMenu");
  });

  it("бічна панель: темна, групи «Звіти» й «Адміністрування» згортаються й пам'ятають стан", () => {
    const side = readFileSync(join(ROOT, "src/components/shared/navigation/SideNav.tsx"), "utf8");
    expect(side).toContain("bg-gradient-sidebar");
    expect(side).toContain("NAV_GROUPS");
    const group = readFileSync(
      join(ROOT, "src/components/shared/navigation/SideNavGroup.tsx"),
      "utf8",
    );
    expect(group).toContain("useStoredFlag");
    expect(group).toContain("aria-expanded={isOpen}");
    // Згорнуті пункти не потрапляють у порядок Tab.
    expect(group).toContain("invisible");
  });

  it("екран входу як у дизайні: фото на комп'ютері, банер на телефоні (D315)", () => {
    const login = readFileSync(join(ROOT, "src/app/login/page.tsx"), "utf8");
    expect(login).toContain("<LoginPhotoPanel />");
    expect(login).toContain("<LoginHero />");
    const panel = readFileSync(join(ROOT, "src/components/loginPage/LoginPhotoPanel.tsx"), "utf8");
    // Фото стиснуті у webp і лежать у проєкті; без руху лишається перший кадр.
    expect(panel).toContain("/images/login/shipment.webp");
    expect(panel).toContain("/images/login/pellets.webp");
    expect(panel).toContain("motion-safe:animate-login-photo");
    expect(panel).toContain('aria-hidden="true"');
    for (const file of ["shipment.webp", "pellets.webp"]) {
      expect(statSync(join(ROOT, "public/images/login", file)).size).toBeLessThan(150_000);
    }
  });

  it("усі попапи однієї ширини, як меню в дизайні", () => {
    const popup = readFileSync(join(ROOT, "src/components/shared/popup/Popup.tsx"), "utf8");
    expect(popup).toContain("w-[min(15rem,");
    expect(popup).toContain("shadow-menu");
    for (const file of ["BottomNav.tsx", "UserMenu.tsx"]) {
      const source = readFileSync(join(ROOT, "src/components/shared/navigation", file), "utf8");
      expect(source, file).not.toMatch(/w-\[min\(/);
    }
  });

  it("локація в шапці: вибір для ролей без локації, підпис без рамки для решти", () => {
    const shell = readFileSync(join(ROOT, "src/components/shared/layout/AppShell.tsx"), "utf8");
    expect(shell).toContain("locationFilter.isSelectable");
    expect(shell).toContain("<LocationSelect");
    expect(shell).toContain('<Tag variant="plain">');
    const header = readFileSync(join(ROOT, "src/components/shared/header/Header.tsx"), "utf8");
    expect(header).toContain("location: ReactNode");
    // Кнопка вибору: звичайна контурна кнопка 44 px.
    const select = readFileSync(
      join(ROOT, "src/components/shared/header/LocationSelect.tsx"),
      "utf8",
    );
    expect(select).toContain('getButtonClassName({ variant: "outline" })');
    // Попап стає прямо під кнопкою (anchorRef), має типову ширину `Popup` (без власного w-)
    // і текст 16 px.
    expect(select).toContain("anchorRef={triggerRef}");
    expect(select).not.toMatch(/w-\[min\(/);
    const popup = readFileSync(join(ROOT, "src/components/shared/popup/Popup.tsx"), "utf8");
    expect(popup).toContain("anchorRef");
    expect(popup).toContain("ANCHOR_GAP");
    const userMenu = readFileSync(
      join(ROOT, "src/components/shared/navigation/UserMenu.tsx"),
      "utf8",
    );
    expect(userMenu).toContain("anchorRef={triggerRef}");
  });

  it("«Назад» на екранах: компонент BackLink зі значком, а не стрілка-символ у тексті", () => {
    const back = readFileSync(join(ROOT, "src/components/shared/links/BackLink.tsx"), "utf8");
    expect(back).toContain("ChevronIcon");
    // Висота від 44 px (вимога ТЗ); наведення через hover: (у Tailwind 4 лише з мишкою).
    expect(back).toContain("min-h-11");
    expect(back).toContain("hover:");
    for (const file of ["NewUserContent.tsx", "UserDetailContent.tsx"]) {
      const source = readFileSync(join(ROOT, "src/components/usersPage", file), "utf8");
      expect(source, file).toContain("<BackLink");
      expect(source, file).not.toContain("←");
    }
  });

  it("пароль користувача власник не вигадує: «Згенерувати» при створенні й зміні пароля", () => {
    for (const file of ["UserForm.tsx", "ResetPasswordForm.tsx"]) {
      const source = readFileSync(join(ROOT, "src/components/usersPage", file), "utf8");
      expect(source, file).toContain("<GeneratePasswordField");
    }
    const field = readFileSync(
      join(ROOT, "src/components/shared/customizedInput/GeneratePasswordField.tsx"),
      "utf8",
    );
    expect(field).toContain("Згенерувати");
    expect(field).toContain("Скопіювати");
    // Згенерований пароль показується одразу: власник має його побачити й передати.
    expect(field).toContain("setIsVisible(true)");
  });

  it("«Вийти» лише в меню: на сторінці профілю кнопки виходу немає", () => {
    const profile = readFileSync(
      join(ROOT, "src/components/profilePage/ProfileContent.tsx"),
      "utf8",
    );
    // Ні дії виходу, ні форми з кнопкою (у коментарі про це слово згадується, тож за текст не перевіряємо).
    expect(profile).not.toContain("signOut");
    expect(profile).not.toContain("<form");
    const more = readFileSync(join(ROOT, "src/components/shared/navigation/MoreMenu.tsx"), "utf8");
    expect(more).toContain("Вийти");
  });

  it("модальне вікно не зсуває сторінку: місце під смугу прокрутки зарезервоване", () => {
    // Без scrollbar-gutter смуга зникає разом із прокруткою, і вміст стрибає на її ширину.
    expect(css).toMatch(/html\s*{\s*scrollbar-gutter:\s*stable/);
    expect(css).toMatch(/body:has\(dialog\[open\]\)\s*{\s*overflow:\s*hidden/);
  });

  it("фокус з'являється плавно: контур завжди є, але прозорий, при фокусі змінюється колір", () => {
    // Як у дизайні: м'яке кільце 3 px щільно по краю елемента (D311).
    expect(css).toMatch(/outline:\s*3px solid transparent/);
    expect(css).toMatch(/outline-color/);
    expect(css).toMatch(/:focus-visible\s*{\s*outline-color:\s*var\(--color-blue-focus\)/);
  });

  it("шрифт бренду e-Ukraine лежить у проєкті й підключений локально, без CDN (D309)", () => {
    expect(css).toContain("--font-brand");
    const font = readFileSync(join(ROOT, "src/app/fonts/eUkraine.ts"), "utf8");
    expect(font).toContain('from "next/font/local"');
    for (const weight of ["400", "500", "700"]) {
      expect(statSync(join(ROOT, `src/app/fonts/e-ukraine-${weight}.woff2`)).size).toBeGreaterThan(
        0,
      );
    }
    const layout = readFileSync(join(ROOT, "src/app/layout.tsx"), "utf8");
    expect(layout).toContain("eUkraine.variable");
    expect(layout).toContain("font-brand");
  });

  it("вікно прокручується лише вгору-вниз, поле дати на iPhone не ширше за контейнер (D402)", () => {
    expect(read("src/components/shared/modal/Modal.tsx")).toContain("relative overflow-x-clip");
    expect(read("src/components/shared/customizedInput/CustomizedInput.tsx")).toContain(
      "min-w-0 max-w-full appearance-none",
    );
  });

  it("приховані поля прокручуються разом із вмістом вікна, а не розтягують його (D398)", () => {
    const read = (file: string) =>
      readFileSync(join(ROOT, `src/components/shared/${file}`), "utf8");
    expect(read("modal/Modal.tsx")).toMatch(
      /overflow-y-auto overscroll-contain">\s*<div className="relative /,
    );
    expect(read("customizedInput/Switch.tsx")).toContain('"relative flex min-h-11');
    expect(read("customizedInput/ChoiceGroup.tsx")).toContain('cn("relative"');
  });

  it("налаштування «так / ні» перемикачем, вибір рядків прапорцем (D313)", () => {
    const read = (file: string) => readFileSync(join(ROOT, file), "utf8");
    for (const file of [
      "src/components/financePage/CategoriesSection.tsx",
      "src/components/usersPage/UserForm.tsx",
      "src/components/clientsPage/ClientForm.tsx",
      "src/components/clientsPage/ContactForm.tsx",
      "src/components/clientsPage/AddressForm.tsx",
      "src/components/productionPage/DeviceToggles.tsx",
    ]) {
      expect(read(file), file).toContain("<Switch");
      expect(read(file), file).not.toContain("<Checkbox");
    }
    expect(read("src/components/shared/customizedInput/Switch.tsx")).toContain('role="switch"');
    expect(read("src/components/shipmentsPage/ShipmentDayList.tsx")).toContain("<Checkbox");
  });

  it("нові спільні компоненти вживаються на сторінках, а не лише в каталозі", () => {
    const read = (file: string) => readFileSync(join(ROOT, file), "utf8");
    expect(read("src/components/cashPage/CashSummary.tsx")).toMatch(/<KpiCard\s+accent/);
    expect(read("src/components/productionPage/ProductionSummary.tsx")).toContain("<KpiGrid");
    expect(read("src/components/ordersPage/OrderHistory.tsx")).toContain("<Timeline");
    expect(read("src/components/pricesPage/PriceHistory.tsx")).toContain("<Timeline");
    expect(read("src/components/productionPage/ProductionSortControl.tsx")).toContain(
      "<SegmentedControl",
    );
    expect(read("src/components/boxesPage/GenerateBoxesForm.tsx")).toContain("<Stepper");
    expect(read("src/components/ordersPage/OrderBoxesField.tsx")).toContain("<Stepper");
  });

  it("модальне вікно: нижнє на телефоні, по центру від md, на нативному dialog (D313)", () => {
    const read = (file: string) => readFileSync(join(ROOT, file), "utf8");
    const modal = read("src/components/shared/modal/Modal.tsx");
    expect(modal).toContain("<dialog");
    expect(modal).toContain("showModal()");
    expect(modal).toContain("animate-sheet-in");
    expect(modal).toContain("md:animate-modal-in");
    expect(modal).toContain('aria-label="Закрити"');
    // Вміст вікна з основою auto: з `flex-1` Safari на iPhone стискав його до нуля (D369).
    expect(modal).toContain("min-h-0 flex-auto overflow-x-hidden overflow-y-auto");
    expect(modal).not.toContain("min-h-0 flex-1 overflow-y-auto");
    // «Ще» на телефоні відкриває саме це вікно з розділами картками.
    const bar = read("src/components/shared/navigation/BottomNav.tsx");
    expect(bar).toContain("<Modal isOpen={isMoreOpen}");
    expect(bar).not.toContain("<Popup");
    expect(read("src/components/shared/navigation/MoreSheet.tsx")).toContain("NAV_GROUPS");
  });

  it("успіх форми показує toast, помилка лишається під формою (D313)", () => {
    const read = (file: string) => readFileSync(join(ROOT, file), "utf8");
    const message = read("src/components/shared/form/FormMessage.tsx");
    expect(message).toContain("showToast(state.message)");
    expect(message).toContain('variant="error"');
    expect(message).not.toContain('variant="success"');
    // Місце для повідомлень одне на весь застосунок і озвучується читалкою.
    expect(read("src/app/layout.tsx")).toContain("<Toaster />");
    expect(read("src/components/shared/toast/Toaster.tsx")).toContain('role="status"');
  });

  it("сторінки не задають кольори кодами: лише токени з globals.css", () => {
    const offenders = sourceFiles(join(ROOT, "src/components"))
      .filter((file) => !file.includes("uiKitPage"))
      .filter((file) => /#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(readFileSync(file, "utf8")))
      .map((file) => file.replace(`${ROOT}/`, ""));
    expect(offenders).toEqual([]);
  });

  const read = (file: string) => readFileSync(join(ROOT, file), "utf8");

  /** Файли сторінок (усе, крім спільних компонентів і каталогу `/ui-kit`). */
  const pageFiles = () =>
    sourceFiles(join(ROOT, "src/components"))
      .filter((file) => !file.includes("components/shared/") && !file.includes("uiKitPage"))
      .map((file) => ({ file: file.replace(`${ROOT}/`, ""), text: readFileSync(file, "utf8") }));

  it("картки на сторінках лише через Card чи getCardClassName, без власних рамок і фону", () => {
    // Єдиний виняток: рамка вікна камери в сканері, що блимає зеленим чи червоним.
    const offenders = pageFiles()
      .filter(({ file }) => !file.endsWith("boxesPage/BoxScanner.tsx"))
      .filter(({ text }) => /\brounded-card\b/.test(text))
      .map(({ file }) => file);
    expect(offenders).toEqual([]);
    expect(read("src/components/shared/cards/Card.tsx")).toContain("getCardClassName");
  });

  it("прапорці й багаторядкові поля на сторінках лише спільні (Checkbox, CheckboxMark, CustomizedInput)", () => {
    const offenders = pageFiles()
      .filter(({ text }) => /type="checkbox"|<textarea\b|\baccent-/.test(text))
      .map(({ file }) => file);
    expect(offenders).toEqual([]);
    expect(read("src/components/shared/customizedInput/Checkbox.tsx")).toContain("<CheckboxMark");
  });

  it("підказки, вибір і дати лише спільні (D317)", () => {
    const pages = pageFiles();
    // Підказки під пошуком (клієнт, міста, відділення, вулиці) лише OptionList, без своїх кнопок.
    expect(pages.filter(({ text }) => /<button\b/.test(text)).map(({ file }) => file)).toEqual([]);
    expect(pages.filter(({ text }) => /type="radio"/.test(text)).map(({ file }) => file)).toEqual(
      [],
    );
    expect(read("src/components/ordersPage/ClientPicker.tsx")).toContain("<OptionList");
    expect(read("src/components/ordersPage/OrderForm.tsx")).toMatch(
      /<ChoiceGroup\s+name="deliveryMethod"/,
    );
    // Одиниця («кг», «₴», «%») у полі, а не в кінці підпису.
    expect(
      pages
        .filter(({ text }) => /label=(\{`|")[^"`\n]*, (кг|₴|%)(`\}|")/.test(text))
        .map(({ file }) => file),
    ).toEqual([]);
    // Поле дати відкриває спільний календар, системну кнопку сховано.
    const input = read("src/components/shared/customizedInput/CustomizedInput.tsx");
    expect(input).toContain("<Calendar");
    expect(input).toContain("[&::-webkit-calendar-picker-indicator]:hidden");
  });

  it("головні вкладки замовлень з градієнтом, списки з перемикачем вигляду (D317)", () => {
    expect(read("src/components/draftsPage/OrdersTabs.tsx")).toContain('variant="primary"');
    expect(read("src/components/shared/tabs/TabLinks.tsx")).toContain("bg-gradient-button");
    expect(read("src/components/ordersPage/OrdersList.tsx")).toContain(
      'useListView("orders", "table")',
    );
    expect(read("src/components/draftsPage/DraftsContent.tsx")).toContain('storageKey="drafts"');
    // Вигляд пам'ятає пристрій, а телефон завжди показує картки.
    const view = read("src/components/shared/table/ViewSwitch.tsx");
    expect(view).toContain("icelab-view-");
    expect(view).toContain("hidden md:inline-flex");
  });

  it("списки рядками з перемикачем «список / картки» (D318)", () => {
    // Як у прототипі: той самий рядок і в списку, і в картці, вибір пам'ятає пристрій.
    for (const [file, key] of [
      ["src/components/clientsPage/ClientsList.tsx", "clients"],
      ["src/components/usersPage/UsersList.tsx", "users"],
      ["src/components/auditPage/AuditList.tsx", "journal"],
      ["src/components/intakePage/IntakeContent.tsx", "intake"],
      ["src/components/cashPage/CashPageContent.tsx", "cash"],
      ["src/components/paymentsPage/QueueTab.tsx", "pay"],
      ["src/components/paymentsPage/StatementTab.tsx", "pay"],
      ["src/components/paymentsPage/SummaryTab.tsx", "pay"],
      ["src/components/boxesPage/BoxesPageContent.tsx", "box"],
      ["src/components/boxesPage/BoxReturnsContent.tsx", "box"],
      ["src/components/shipmentsPage/ShipmentDayList.tsx", "ttn"],
    ] as const) {
      expect(read(file), file).toContain(`storageKey="${key}"`);
    }
    for (const file of [
      "src/components/clientsPage/ClientListRow.tsx",
      "src/components/auditPage/AuditEntryCard.tsx",
      "src/components/cashPage/CashOrderCard.tsx",
      "src/components/paymentsPage/PaymentCard.tsx",
      "src/components/boxesPage/DebtRows.tsx",
      "src/components/draftsPage/DraftsContent.tsx",
    ]) {
      expect(read(file), file).toContain("<RowItem");
    }
    // Цех: таблиця типово, і на телефоні теж (D387).
    const board = read("src/components/productionPage/ProductionBoard.tsx");
    expect(board).toContain('useListView("production", "table")');
    expect(board).toContain("<ProductionMobileTable");
    // На телефоні завжди картки: вигляд «список» вмикається лише від md.
    expect(read("src/components/shared/rowList/RowList.tsx")).toContain("md:data-[view=list]:flex");
  });

  it("невеликі блоки з наявних даних (D319)", () => {
    const shipments = read("src/components/shipmentsPage/ShipmentDayList.tsx");
    expect(shipments).toContain("<StepStrip");
    expect(shipments).toContain("<StatPills");
    expect(read("src/components/intakePage/IntakeContent.tsx")).toContain("<StepStrip");
    expect(read("src/components/npPage/NpSettingsContent.tsx")).toContain("Потребує уваги");
    expect(read("src/components/auditPage/AuditList.tsx")).toContain("<RowGroupHeader");
    for (const file of [
      "src/components/pricesPage/PricesPageContent.tsx",
      "src/components/pricesPage/BoxPricesSection.tsx",
      "src/components/pricesPage/ProductPriceSection.tsx",
      "src/components/analyticsPage/AnalyticsContent.tsx",
    ]) {
      expect(read(file), file).toContain("<KpiCard");
    }
    expect(read("src/components/pricesPage/ProductsSection.tsx")).toContain("<RowItem");
    expect(read("src/components/directoriesPage/DirectoriesContent.tsx")).toContain(
      'variant="side"',
    );
    expect(read("src/components/analyticsPage/AnalyticsContent.tsx")).toContain("<ProgressBar");
  });

  it("вікна замість розкривних блоків і без нових вкладок (D320)", () => {
    // Нових вкладок CRM не відкриває: ні target="_blank", ні window.open.
    for (const file of sourceFiles(join(ROOT, "src"))) {
      const source = readFileSync(file, "utf8");
      expect(source, file).not.toMatch(/_blank|window\.open\(/);
    }
    // PDF віддаються файлом, а не відкриваються у вкладці.
    expect(read("src/app/api/boxes/labels/route.ts")).toContain("attachment;");
    expect(read("src/app/api/shipments/[id]/sticker/route.ts")).toContain("attachment;");
    // Сторінки у вікні за адресою; сусідні сторінки не перехоплюються.
    for (const route of [
      "(.)orders/[id]",
      "(.)orders/[id]/edit",
      "(.)boxes/[code]",
      "(.)clients/new",
      "(.)users/[id]",
    ]) {
      expect(read(`src/app/(app)/@modal/${route}/page.tsx`)).toContain("<RouteModal");
    }
    expect(read("src/proxy.ts")).toContain("NOT_INTERCEPTED");
    expect(read("src/components/shared/modal/Modal.tsx")).toContain("animate-panel-in");
    expect(css).toContain("@keyframes panel-in");
    // Дії у вікнах.
    for (const file of [
      "src/components/pricesPage/PricesPageContent.tsx",
      "src/components/pricesPage/BoxPricesSection.tsx",
      "src/components/pricesPage/ProductPriceSection.tsx",
      "src/components/pricesPage/ProductsSection.tsx",
      "src/components/directoriesPage/DirectoriesContent.tsx",
      "src/components/cashPage/CashOrderCard.tsx",
      "src/components/paymentsPage/QueueTab.tsx",
      "src/components/npPage/NpSettingsContent.tsx",
      "src/components/financePage/FinancePageContent.tsx",
      "src/components/financePage/MonthPageContent.tsx",
      "src/components/auditPage/AuditEntryCard.tsx",
    ]) {
      expect(read(file), file).toContain("<ModalButton");
    }
    // Рідкісні дії рядка відкривають вікно з меню «⋯» (D343).
    expect(read("src/components/cashPage/CashOrderCard.tsx")).toContain("<ReverseEntryForm");
    expect(read("src/components/productionPage/ProductionMenu.tsx")).toContain(
      "<ProductionEditForm",
    );
    for (const file of [
      "src/components/ordersPage/OrderFilters.tsx",
      "src/components/clientsPage/ClientFilters.tsx",
      "src/components/paymentsPage/StatementFilters.tsx",
    ]) {
      expect(read(file), file).toContain("<FiltersButton");
    }
    for (const file of [
      "src/components/ordersPage/OrdersPageContent.tsx",
      "src/components/clientsPage/ClientsPageContent.tsx",
      "src/components/usersPage/UsersPageContent.tsx",
      "src/components/boxesPage/BoxesPageContent.tsx",
    ]) {
      expect(read(file), file).toContain("<Fab");
    }
    // Кнопка не закриває останню картку: з нею під списком більше місця (D372).
    expect(read("src/components/shared/buttons/Fab.tsx")).toContain("data-fab");
    expect(read("src/components/shared/layout/AppShell.tsx")).toContain(
      "max-md:has-[[data-fab]]:pb-[calc(10.5rem+env(safe-area-inset-bottom))]",
    );
  });

  it("Картки вгорі як у прототипі (D345)", () => {
    const card = read("src/components/shared/cards/KpiCard.tsx");
    // Сніжинка в куті головної картки, другорядна картка лише на широкому, пояснення в один рядок.
    expect(card).toContain("{mark ?? <FlakeIcon />}");
    expect(card).toContain('isOptional && "max-wide:hidden"');
    expect(card).toContain('"truncate text-grey-muted"');
    // На телефоні без сиріт: непарна остання картка на всю ширину.
    expect(read("src/components/shared/cards/KpiGrid.tsx")).toContain(
      ":last-child:nth-child(even)]:col-span-full",
    );
    expect(read("src/components/ordersPage/OrdersSummary.tsx")).toContain("isOptional");
    expect(read("src/components/cashPage/CashSummary.tsx")).toContain("mark={<CashIcon />}");
    // Прайс: темна картка виду льоду, якого продали найбільше за 30 днів.
    expect(read("src/components/pricesPage/PricesPageContent.tsx")).toContain("accent={isMain}");
    expect(read("src/app/(app)/prices/page.tsx")).toContain("summarizeOrders(");
  });

  it("Рядок і картка списку як у прототипі (D343)", () => {
    const item = read("src/components/shared/rowList/RowItem.tsx");
    // Головна дія на всю ширину картки, «⋯» у правому верхньому куті картки.
    expect(item).toContain("action?: ReactNode");
    expect(item).toContain("menu?: ReactNode");
    expect(item).toContain("*:min-h-11 *:flex-1");
    expect(item).toContain("absolute top-3 right-3");
    const menu = read("src/components/shared/rowList/RowMenu.tsx");
    expect(menu).toContain('aria-haspopup="menu"');
    expect(menu).toContain("<Popup");
    expect(menu).toContain("ModalCloseContext");
    for (const file of [
      "src/components/paymentsPage/QueueTab.tsx",
      "src/components/cashPage/CashOrderCard.tsx",
      "src/components/usersPage/UsersList.tsx",
      "src/components/shipmentsPage/ShipmentDayList.tsx",
      "src/components/productionPage/ProductionMenu.tsx",
    ]) {
      expect(read(file), file).toContain("<RowMenu");
    }
    // Один підпис «Зіставити», без «· є підказки».
    expect(read("src/components/paymentsPage/QueueTab.tsx")).not.toContain("є підказки");
    // Накладні: мітка стану накладної, а не статусу замовлення.
    const shipments = read("src/components/shipmentsPage/ShipmentDayList.tsx");
    expect(shipments).toContain('"Без ТТН"');
    expect(shipments).toContain('"Потрібна дія"');
    expect(shipments).not.toContain("ORDER_STATUS_LABELS");
    // Кружечок з першою літерою чи цифрою, без розділових знаків.
    for (const file of [
      "src/components/clientsPage/ClientListRow.tsx",
      "src/components/usersPage/UsersList.tsx",
      "src/components/paymentsPage/DebtsTab.tsx",
    ]) {
      expect(read(file), file).toContain("getInitial(");
      expect(read(file), file).not.toContain(".slice(0, 1)");
    }
  });

  it("Панель над списком як у прототипі (D344)", () => {
    const toolbar = read("src/components/shared/search/ListToolbar.tsx");
    // Один рядок від планшета; на телефоні значок фільтрів у полі пошуку.
    expect(toolbar).toContain("md:flex-row md:flex-wrap");
    expect(toolbar).toContain("<FiltersAsIcon>");
    expect(toolbar).toContain("<SearchWithInset>");
    expect(read("src/components/shared/search/FiltersButton.tsx")).toContain(
      "useContext(FiltersTriggerContext)",
    );
    expect(read("src/components/shared/search/SearchField.tsx")).toContain("max-md:pr-21");
    for (const file of [
      "src/components/ordersPage/OrdersPageContent.tsx",
      "src/components/clientsPage/ClientsPageContent.tsx",
    ]) {
      expect(read(file), file).toContain("filters={");
    }
    // Бокси: один список «Усі статуси» з типами групою, «Згенерувати» в «⋯» на телефоні.
    const boxes = read("src/components/boxesPage/BoxesPageContent.tsx");
    expect(boxes).toContain("<BoxStatusFilter");
    expect(boxes).not.toContain("<FiltersButton");
    expect(boxes).toContain("<PageMenu>");
    expect(read("src/components/boxesPage/BoxStatusFilter.tsx")).toContain('group: "Тип бокса"');
    expect(read("src/components/shared/customizedSelect/CustomizedSelect.tsx")).toContain(
      "startsGroup",
    );
    // Журнал: фільтри видно одразу, без вікна.
    const audit = read("src/components/auditPage/AuditFilters.tsx");
    expect(audit).not.toContain("FiltersButton");
    expect(audit).toContain("grid grid-cols-2");
  });

  it("гроші й накладні як у прототипі (D348)", () => {
    // Платіж у три рядки: без «Від: <платник>» під назвою платника.
    const payment = read("src/components/paymentsPage/PaymentCard.tsx");
    expect(payment).toContain("describePurpose(");
    // Готівка: розділ «Не сплачено за минулі дні» тими самими картками, з датою.
    const cash = read("src/components/cashPage/CashPageContent.tsx");
    expect(cash).toContain("Не сплачено за минулі дні");
    expect(cash).toContain("day.overdue.map");
    expect(read("src/server/cash.ts")).toContain("overdue:");
    // Лічильники накладних щільніше на телефоні.
    expect(read("src/components/shared/chips/StatPills.tsx")).toContain("gap-1 md:gap-1.5");
  });

  it("Виробництво як у прототипі (D347)", () => {
    const board = read("src/components/productionPage/ProductionBoard.tsx");
    // Один рядок керування: звук, вібрація й порядок у вікні зі значка звуку.
    expect(board).toContain("<ProductionSignalButton");
    expect(board).not.toContain("<DeviceToggles");
    // «Нове ×» на картці й у рядку.
    expect(board).toContain("dismissNew(card)");
    expect(read("src/components/shared/chips/Tag.tsx")).toContain("onDismiss?: () => void");
    expect(read("src/components/productionPage/ProductionCard.tsx")).toContain(
      "onDismiss={onDismissNew}",
    );
    expect(read("src/components/productionPage/ProductionTable.tsx")).toContain("<NewTag");
    expect(read("src/components/productionPage/ProductionMobileTable.tsx")).toContain("<NewTag");
    // Картки не вужчі за 280 px, як `.cgrid` у прототипі.
    expect(board).toContain("minmax(17.5rem,1fr)");
  });

  it("Замовлення як у прототипі (D346)", () => {
    // Картка: клієнт і код, вага великим числом і лід, під рискою статус і «№ · сума».
    const row = read("src/components/ordersPage/OrderListRow.tsx");
    expect(row).toContain("text-kpi");
    expect(row).toContain("border-t border-grey-border");
    // Телефон: перемикач поруч із пошуком, коротка таблиця, дні й вкладки на всю ширину.
    const list = read("src/components/ordersPage/OrdersList.tsx");
    expect(list).toContain('useListView("orders-phone", "cards")');
    expect(list).toContain("<OrdersMobileTable");
    expect(list).toContain("<OrdersByDay");
    expect(list).toContain("data-closes-menu");
    expect(read("src/components/ordersPage/OrdersPageContent.tsx")).toContain(
      "phoneAsideId={ORDERS_PHONE_CONTROLS_ID}",
    );
    expect(read("src/components/ordersPage/DayChips.tsx")).toContain('fullWidth="phone"');
    expect(read("src/components/shared/tabs/TabLinks.tsx")).toContain(
      'isPrimary && "max-md:w-full"',
    );
    expect(read("src/components/shared/header/HeaderMenu.tsx")).toContain("[data-closes-menu]");
  });

  it("Аналітика й Фінрезультат як у прототипі (D350)", () => {
    // Вкладка «Звіти» з блоками ТЗ, яких немає на панелі прототипу.
    expect(read("src/utils/analyticsParams.ts")).toContain('"reports"');
    const shell = read("src/components/analyticsPage/AnalyticsShell.tsx");
    expect(shell).toContain('label: "Звіти"');
    // Перемикач локацій і період списками в одному рядку; вибору в шапці на аналітиці немає.
    expect(shell).toContain("<AnalyticsLocationSwitch");
    expect(read("src/components/analyticsPage/AnalyticsFilters.tsx")).toContain(
      "<CustomizedSelect",
    );
    expect(read("src/constants/navigation.ts")).not.toMatch(/^\s*"analytics",$/m);
    // Без заголовка «План і факт», у таблиці числа без «кг».
    const planFact = read("src/components/analyticsPage/PlanFactSection.tsx");
    expect(planFact).not.toContain("<SectionTitle");
    expect(planFact).toContain("По місяцях, кг");
    // Три картки внизу панелі.
    const breakdown = read("src/components/analyticsPage/AnalyticsBreakdown.tsx");
    for (const title of ["Типи льоду", "Менеджери", "Локації"]) expect(breakdown).toContain(title);
    // Фінрезультат на телефоні: перемикач і окремі картки доходів і витрат.
    expect(read("src/components/financePage/ReportContent.tsx")).toContain("<ReportPhone");
    const phone = read("src/components/financePage/ReportPhone.tsx");
    expect(phone).toContain('section("income", "Доходи")');
    expect(phone).toContain('section("costs", "Витрати")');
  });

  it("клієнти, користувачі й довідники як у прототипі (D349)", () => {
    // Клієнт: ціна великим числом із видом льоду в картці, у рядку стовпчиками «кг» і «₴ за кг».
    const client = read("src/components/clientsPage/ClientListRow.tsx");
    expect(client).toContain("headline=");
    expect(client).toContain("isEndListOnly");
    expect(client).toContain("кг / 30 дн.");
    expect(read("src/constants/navigation.ts")).toMatch(/"orders",[\s\S]*"clients",/);
    // Ролі одним перемикачем з усіма ролями.
    expect(read("src/components/shared/chips/FilterChips.tsx")).toContain("<SegmentedControl");
    expect(read("src/app/(app)/users/page.tsx")).not.toContain("option.count > 0");
    // Довідники: сірі лічильники, плашка внизу картки, стрілки в картці під назвою.
    expect(read("src/components/shared/tabs/TabLinks.tsx")).toContain('"text-grey-muted"');
    const directories = read("src/components/directoriesPage/DirectoriesContent.tsx");
    expect(directories).toContain("footer={");
    expect(directories).toContain("isControlListOnly");
  });

  it("Нова Пошта, Прийом заявок, Прайс і Журнал як у прототипі (D351)", () => {
    const np = read("src/components/npPage/NpSettingsContent.tsx");
    // «Потребує уваги»: речення й жирна дія «Налаштувати ›» / «Переглянути ›».
    expect(np).toContain('action: "Налаштувати"');
    expect(np).toContain("{issue.action}");
    // Кнопка кабінету біля «Відправник по локаціях» і одна «Зберегти вагу».
    expect(np).toContain("Завантажити з кабінету Нової Пошти");
    expect(np).toContain(
      "<EmptyWeightForm action={actions.saveWeight} boxTypes={view.boxTypes} />",
    );
    expect(read("src/components/npPage/EmptyWeightForm.tsx")).toContain("Зберегти вагу");
    // Бот і група у вікні «Налаштування бота» з шапки.
    const intake = read("src/components/intakePage/IntakeContent.tsx");
    expect(intake).toContain('label="Налаштування бота"');
    expect(intake).not.toContain('id="intake-bot"');
    // Ціна азоту плиткою в «Товарах», кнопка ціни на всю ширину плитки.
    expect(read("src/components/pricesPage/PricesPageContent.tsx")).toContain("priceCards=");
    expect(read("src/components/pricesPage/ProductPriceSection.tsx")).not.toContain("<section");
    expect(read("src/components/shared/cards/KpiCard.tsx")).toContain('actionsLayout === "price"');
    // Журнал: замок у плашці й період за замовчуванням.
    expect(read("src/components/auditPage/AuditPageContent.tsx")).toContain("icon={<LockIcon");
    expect(read("src/app/(app)/audit/page.tsx")).toContain("withDefaultAuditPeriod(");
  });

  it("закриття вкладеного вікна не закриває зовнішнє (D352)", () => {
    // Календар у формі замовлення — <dialog> усередині вікна. React передає його close і вікну,
    // тож кожне вікно реагує лише на власну подію close.
    for (const file of [
      "src/components/shared/modal/Modal.tsx",
      "src/components/shared/popup/Popup.tsx",
    ]) {
      expect(read(file)).toContain("if (event.target === event.currentTarget) onClose();");
    }
  });

  it("ряд карток зверху на всіх вкладках замовлень (D353)", () => {
    // У прототипі картки лишаються на «Замовленнях», «Чернетках» і «Регулярних».
    expect(read("src/components/draftsPage/DraftsContent.tsx")).toContain(
      "<DraftsSummary drafts={drafts} />",
    );
    expect(read("src/app/(app)/orders/schedules/page.tsx")).toContain(
      "<OrdersSummary summary={summary}",
    );
    // Вихідний текст заявки з довгим рядком не розширює сторінку на телефоні.
    expect(read("src/components/draftsPage/DraftsContent.tsx")).toMatch(
      /<blockquote className="[^"]*break-words/,
    );
  });

  it("решта вікон і невеликих блоків прототипу (D321)", () => {
    const debts = read("src/components/paymentsPage/DebtsTab.tsx");
    expect(debts).toContain("<StatSummary");
    expect(debts).toContain("За терміном");
    expect(debts).toContain("Борг: ${debt.clientName}");
    expect(read("src/components/usersPage/UsersPageContent.tsx")).toContain("<FilterChips");
    expect(read("src/components/usersPage/UsersList.tsx")).toContain('title: "Новий пароль"');
    expect(read("src/components/intakePage/IntakeContent.tsx")).toContain("<TelegramCodeButton");
    const month = read("src/components/financePage/MonthPageContent.tsx");
    // Витрати з «Місяця» переїхали на власні вкладки (D373).
    expect(month).not.toContain("Внести за місяць");
    expect(read("src/components/financePage/VariableExpensesContent.tsx")).toContain("<AddExpense");
    expect(read("src/components/financePage/FixedExpensesContent.tsx")).toContain(
      "<FixedAmountForm",
    );
    const shipments = read("src/components/shipmentsPage/ShipmentDayList.tsx");
    expect(shipments).toContain("Готово: створено ${createdCount} ТТН");
    // Дані отримувача у вікні «Виправити» рядка (D343).
    expect(shipments).toContain('title="Що виправити"');
    expect(shipments).toContain("<RecipientForm");
    for (const route of ["(.)scan", "(.)clients/[id]"]) {
      expect(read(`src/app/(app)/@modal/${route}/page.tsx`)).toContain("<RouteModal");
    }
    // Кружечок з літерою один на всі екрани.
    expect(read("src/components/shared/rowList/RowItem.tsx")).toContain(
      "<Avatar tone={avatarTone}>",
    );
  });

  it("група 4: ролі й доступ, історія експорту, план/факт (D322)", () => {
    expect(read("src/components/usersPage/UsersPageContent.tsx")).toContain("<RolesOverview");
    expect(read("src/components/usersPage/RolesOverview.tsx")).toContain("<Avatar");
    expect(read("src/components/exportPage/ExportAllContent.tsx")).toContain(
      "Хто й коли вивантажував",
    );
    expect(read("src/app/(app)/analytics/page.tsx")).toContain("<PlanFactSection");
    const section = read("src/components/analyticsPage/PlanFactSection.tsx");
    expect(section).toContain("<PlanFactChart");
    expect(section).toContain('label="План продажів"');
    // Кольори графіка лише токенами.
    const chart = read("src/components/shared/charts/PlanFactChart.tsx");
    expect(chart).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
    expect(read("src/app/globals.css")).toMatch(/--color-chart-fact:/);
  });

  it("спільне для всіх екранів після звірки з прототипом (D323)", () => {
    // Дії сторінки в шапці, а не рядками на сторінці.
    expect(read("src/components/shared/header/Header.tsx")).toContain("id={PAGE_ACTIONS_ID}");
    expect(read("src/components/ordersPage/OrdersPageContent.tsx")).toContain("<HeaderAction");
    for (const file of [
      "ordersPage/OrdersPageContent",
      "clientsPage/ClientsPageContent",
      "cashPage/CashPageContent",
      "boxesPage/BoxesPageContent",
    ]) {
      expect(read(`src/components/${file}.tsx`), file).toContain('placement="header"');
    }
    // Вибір локації лише там, де дані ділить локація.
    const nav = read("src/constants/navigation.ts");
    expect(nav).toContain("LOCATION_SCOPED_NAV_IDS");
    // Клієнти з D349: клієнти з замовленнями в обраній локації й ціна для неї.
    expect(nav).not.toMatch(/LOCATION_SCOPED_NAV_IDS = \[[^\]]*"(prices|audit)"/);
    // Пошук і фільтри одним рядком, перехід між днями компактно.
    expect(read("src/components/ordersPage/OrdersPageContent.tsx")).toContain("<ListToolbar");
    expect(read("src/components/shared/navigation/PeriodNav.tsx")).not.toContain("justify-between");
    // У журналі назви таблиць бази не показуємо.
    expect(read("src/server/audit.ts")).not.toContain("text: row.tableName, href: null");
  });

  it("екран «Замовлення» як у прототипі (D324)", () => {
    const content = read("src/components/ordersPage/OrdersPageContent.tsx");
    expect(content).toContain("<OrdersSummary");
    expect(content).toContain("id={ORDERS_CONTROLS_ID}");
    expect(read("src/app/(app)/orders/page.tsx")).toContain("summarizeOrders(db, user, query)");
    expect(read("src/components/ordersPage/OrdersList.tsx")).toContain("<SlotPortal");
    expect(read("src/components/ordersPage/DayChips.tsx")).toContain('variant="soft"');
    // Темна головна картка й «таблетки» на ній лише токенами.
    expect(read("src/components/ordersPage/OrdersSummary.tsx")).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
  });

  it("екран «Виробництво» як у прототипі (D325)", () => {
    const summary = read("src/components/productionPage/ProductionSummary.tsx");
    expect(summary).toContain('label="Разом за день"');
    // Невисокі плитки в рядку з днем (D387).
    expect(summary).toContain("isCompact");
    const card = read("src/components/productionPage/ProductionCard.tsx");
    expect(card).toContain("<TruckIcon");
    expect(card).toContain('title="Коментар"');
    expect(card).toContain("border-green");
    expect(read("src/components/productionPage/ProductionBoard.tsx")).toContain(
      "minmax(17.5rem,1fr)",
    );
  });

  it("екран «Оплати» як у прототипі (D326)", () => {
    const content = read("src/components/paymentsPage/PaymentsContent.tsx");
    expect(content).toContain("count: queueCount");
    expect(content).toContain("id={PAYMENTS_CONTROLS_ID}");
    const queue = read("src/components/paymentsPage/QueueTab.tsx");
    expect(queue).toContain('title="Платежі без замовлення"');
    expect(queue).toContain('buttonVariant="fill"');
    expect(queue).toContain("switchSlotId={PAYMENTS_CONTROLS_ID}");
    expect(read("src/components/shared/rowList/RowList.tsx")).toContain(
      "<SlotPortal id={switchSlotId}>",
    );
  });

  it("екран «Готівка» як у прототипі (D327)", () => {
    const summary = read("src/components/cashPage/CashSummary.tsx");
    expect(summary).toContain('label="Каса за день"');
    expect(summary).toContain('"ще не здали"');
    expect(summary).toContain('unit="₴"');
    expect(read("src/components/shared/cards/KpiCard.tsx")).toContain('tone === "danger"');
    const card = read("src/components/cashPage/CashOrderCard.tsx");
    expect(card).toContain("<PlusIcon");
    expect(card).toContain("text-red-error");
    expect(read("src/components/cashPage/CashPageContent.tsx")).toContain("toolbar={");
  });

  it("екран «Накладні» як у прототипі (D328)", () => {
    const list = read("src/components/shipmentsPage/ShipmentDayList.tsx");
    expect(list).toContain("Обрати всі готові");
    expect(list).toContain("switchSlotId={SHIPMENTS_CONTROLS_ID}");
    expect(list).not.toContain("icon: <TickIcon />");
    expect(read("src/components/shared/steps/StepStrip.tsx")).toContain("index + 1");
  });

  it("екран «Клієнти» як у прототипі (D329)", () => {
    expect(read("src/components/shared/search/ListToolbar.tsx")).toContain("id={controlsId}");
    expect(read("src/components/clientsPage/ClientsPageContent.tsx")).toContain(
      "controlsId={CLIENTS_CONTROLS_ID}",
    );
    expect(read("src/components/clientsPage/ClientsList.tsx")).toContain(
      "switchSlotId={CLIENTS_CONTROLS_ID}",
    );
    expect(read("src/components/clientsPage/ClientListRow.tsx")).toContain("за 30 днів");
  });

  it("екран «Бокси» як у прототипі (D330)", () => {
    const content = read("src/components/boxesPage/BoxesPageContent.tsx");
    expect(content).toContain("controlsId={BOXES_CONTROLS_ID}");
    expect(content).toContain("switchSlotId={BOXES_CONTROLS_ID}");
  });

  it("«Аналітика» й «Фінрезультат» як у прототипі (D331, D332)", () => {
    const plan = read("src/components/analyticsPage/PlanFactSection.tsx");
    expect(plan).toContain("isRowHighlighted=");
    expect(plan).toContain('month: "Разом"');
    expect(read("src/components/shared/table/DataTable.tsx")).toContain("<tfoot>");
    expect(read("src/app/(app)/finance/page.tsx")).toContain('redirect("/finance/report")');
    const report = read("src/components/financePage/ReportContent.tsx");
    expect(report).toContain('"Доходи"');
    // Долари без курсу: перемикач показує вибір, а екран просить курс (D374).
    expect(report).toContain("activeId={currency}");
    expect(report).toContain("needsRate ?");
    expect(report).toContain("<Card");
  });

  it("«Прайс», «Журнал змін» і «Експорт» як у прототипі (D333–D335)", () => {
    expect(read("src/components/pricesPage/PricesPageContent.tsx")).toContain("Лід, ₴ за кг");
    expect(read("src/components/pricesPage/BoxPricesSection.tsx")).toContain("Нова ціна від дати");
    const entry = read("src/components/auditPage/AuditEntryCard.tsx");
    expect(entry).toContain("SECTION_ICONS");
    expect(entry).toContain("ACTION_TAGS");
    expect(read("src/components/auditPage/AuditFilters.tsx")).toContain("isLabelHidden={isInline}");
    expect(read("src/components/exportPage/ExportAllContent.tsx")).toContain("EXPORT_PARTS");
  });

  it("«Користувачі» й «Довідники» як у прототипі (D336, D337)", () => {
    const users = read("src/components/usersPage/UsersList.tsx");
    expect(users).toContain("ROLE_TAGS");
    expect(users).toContain('"це ви"');
    expect(read("src/components/usersPage/UsersPageContent.tsx")).toContain("<SearchField");
    expect(read("src/components/shared/rowList/RowList.tsx")).toContain("heading");
    const directories = read("src/components/directoriesPage/DirectoriesContent.tsx");
    expect(directories).toContain("titleAside=");
    expect(directories).toContain("<PencilIcon");
  });

  it("«Нова Пошта» й «Прийом заявок» як у прототипі (D338, D339)", () => {
    const np = read("src/components/npPage/NpSettingsContent.tsx");
    expect(np).toContain("StatusValue");
    expect(np).toContain("<DetailList");
    expect(read("src/components/npPage/EmptyWeightForm.tsx")).toContain('unit="кг"');
    const intake = read("src/components/intakePage/IntakeContent.tsx");
    expect(intake).toContain('id="intake-users"');
    expect(intake).toContain('trigger="icon"');
  });

  it("Екрани на ширині телефона (D340)", () => {
    expect(read("src/components/shared/header/Header.tsx")).toContain("<HeaderMenu />");
    expect(read("src/components/shared/hint/ScreenHint.tsx")).toContain("<PageMenu>");
    expect(read("src/components/shared/export/ExportButton.tsx")).toContain("<PageMenu>");
    expect(read("src/constants/navigation.ts")).toContain('barLabel: "Цех"');
    expect(read("src/components/shared/navigation/navItemStyles.ts")).toContain(
      "tracking-[-0.03em]",
    );
    expect(read("src/components/shared/table/DataTable.tsx")).toContain("min-w-150");
    // Найменший шрифт CRM 11 px (нижня панель, назви груп); дрібніших токенів немає.
    const sizes = [...read("src/app/globals.css").matchAll(/--fs-[a-z-]+:\s*([\d.]+)rem/g)].map(
      (match) => Number(match[1]) * 16,
    );
    expect(sizes.length).toBeGreaterThan(5);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(11);
  });

  it("Черга оплат по сторінках (D341)", () => {
    expect(read("src/components/paymentsPage/QueueTab.tsx")).toContain("<PageNav");
    expect(read("src/components/paymentsPage/StatementTab.tsx")).toContain("<PageNav");
  });

  it("Шапка й навігація як у прототипі (D342)", () => {
    const css = read("src/app/globals.css");
    // Назва розділу 22 px і поля 16 px на будь-якому телефоні, як у прототипі; вузьку шапку D341 прибрано.
    expect(css).not.toMatch(/--fs-h1: 1\.25rem/);
    expect(read("src/components/shared/header/Header.tsx")).not.toContain("max-2xs");
    expect(css).toContain("--breakpoint-wide: 90rem");
    const select = read("src/components/shared/header/LocationSelect.tsx");
    expect(select).toContain("shortAllLabel");
    expect(select).toContain("md:max-lg:hidden wide:hidden");
    expect(read("src/components/shared/layout/AppShell.tsx")).toContain(
      "shortAllLabel={ALL_LOCATIONS_SHORT_LABEL}",
    );
    const side = read("src/components/shared/navigation/SideNav.tsx");
    expect(side).toContain('[aria-current="page"]');
    expect(side).toContain("count={counts?.[item.id]}");
    expect(read("src/components/shared/navigation/NavItem.tsx")).toContain("sideCountClassName");
    const bar = read("src/components/shared/navigation/BottomNav.tsx");
    expect(bar).toContain("!phoneOverflowIds.includes(activeSectionId)");
    expect(read("src/app/(app)/layout.tsx")).toContain("loadNavCounts(");
  });
});
