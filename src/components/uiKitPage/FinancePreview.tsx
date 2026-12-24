import type { Co2PageData } from "@/server/finance/co2";
import type { FormAction } from "../clientsPage/clientActions";
import FinancePageContent from "../financePage/FinancePageContent";
import MonthPageContent from "../financePage/MonthPageContent";
import ReportContent from "../financePage/ReportContent";
import { buildReport } from "@/server/finance/month-rules";
import type { FixedPageData, VariablePageData } from "@/server/finance/expenses";
import type { MonthPageData } from "@/server/finance/month";
import FixedExpensesContent from "../financePage/FixedExpensesContent";
import VariableExpensesContent from "../financePage/VariableExpensesContent";

const DATA: Co2PageData = {
  locations: [
    { id: "preview-kyiv", code: "kyiv", name: "Київ" },
    { id: "preview-lviv", code: "lviv", name: "Львів" },
  ],
  location: { id: "preview-kyiv", code: "kyiv", name: "Київ" },
  today: "2026-11-26",
  startedOn: "2026-11-01",
  stockKg: 1240.5,
  stockValue: "37215.00",
  norm: 2.7,
  shortageKg: 135,
  missingNorm: false,
  months: [
    {
      month: "2026-11",
      orders: { iceKg: 2100, co2Kg: 5670, cost: "161595.00" },
      writeoffs: { iceKg: 24, co2Kg: 64.8, cost: "1944.00" },
      shortageKg: 135,
    },
  ],
  receipts: [
    { id: "r2", date: "2026-11-18", kg: 4000, pricePerKg: "30.00", note: "Друга поставка" },
    { id: "r1", date: "2026-11-01", kg: 3000, pricePerKg: "27.00", note: null },
  ],
  adjustments: [{ id: "a1", date: "2026-11-20", kg: -35, note: "Звірили за вагами" }],
  writeoffs: [{ id: "w1", date: "2026-11-21", kg: 8, note: "Залишок за тиждень" }],
  norms: [{ id: "n1", validFrom: "2026-01-01", norm: 2.7 }],
};

const zero = { ice: 0, delivery: 0, boxes: 0, other: 0 };
const noCo2 = { orders: 0, writeoffs: 0, shortageGrams: 0 };

const MONTH: MonthPageData = {
  month: "2026-10",
  currentMonth: "2026-11",
  closedAt: null,
  report: buildReport({
    month: "2026-10",
    usdRate: 42,
    columns: [
      {
        locationId: "preview-kyiv",
        name: "Київ",
        revenue: { ice: 41_250_000, delivery: 1_830_000, boxes: 2_400_000, other: 0 },
        otherIncome: [],
        co2: { orders: 16_159_500, writeoffs: 194_400, shortageGrams: 0 },
        expenses: [
          { label: "Зарплати й премії", kopecks: 9_000_000, isFixed: true },
          { label: "Електроенергія", kopecks: 1_245_000 },
        ],
        commissions: [
          { profileId: "m1", name: "Тестовий менеджер", grams: 2_100_000, rateKopecks: 200 },
        ],
      },
      {
        locationId: "preview-lviv",
        name: "Львів",
        revenue: { ...zero, ice: 12_600_000 },
        otherIncome: [],
        co2: { ...noCo2, orders: 5_100_000 },
        expenses: [],
        commissions: [],
      },
      {
        locationId: null,
        name: "Спільні",
        revenue: zero,
        otherIncome: [],
        co2: noCo2,
        expenses: [{ label: "Бухгалтер", kopecks: 800_000, isFixed: true }],
        commissions: [],
      },
    ],
  }),
  managers: [{ profileId: "m1", name: "Тестовий менеджер", rate: "2.00" }],
};

const PLACES = [
  { id: "preview-kyiv", name: "Київ" },
  { id: "preview-lviv", name: "Львів" },
];
const CATEGORIES: VariablePageData["categories"] = [
  {
    id: "c1",
    name: "Зарплати й премії",
    kind: "expense",
    isFixed: true,
    isActive: true,
    isUsed: true,
  },
  { id: "c2", name: "Оренда бочки", kind: "expense", isFixed: true, isActive: true, isUsed: false },
  { id: "c3", name: "Паливо", kind: "expense", isFixed: false, isActive: true, isUsed: true },
  { id: "c4", name: "Ремонт авто", kind: "expense", isFixed: false, isActive: true, isUsed: true },
  { id: "c5", name: "Інші доходи", kind: "income", isFixed: false, isActive: true, isUsed: true },
];
const PERIOD = {
  month: "2026-11",
  currentMonth: "2026-11",
  today: "2026-11-26",
  closedAt: null,
};

const VARIABLE: VariablePageData = {
  ...PERIOD,
  places: PLACES,
  categories: CATEGORIES,
  expenses: 965_000,
  incomes: 120_000,
  byPlace: [
    { name: "Київ", kopecks: 815_000 },
    { name: "Спільна", kopecks: 150_000 },
  ],
  entries: [
    {
      id: "e1",
      spentOn: "2026-11-24",
      categoryId: "c4",
      category: "Ремонт авто",
      kind: "expense",
      locationId: "preview-kyiv",
      place: "Київ",
      amount: "8150.00",
      note: "Заміна гальмівних колодок на бусі",
    },
    {
      id: "e2",
      spentOn: "2026-11-18",
      categoryId: "c5",
      category: "Інші доходи",
      kind: "income",
      locationId: null,
      place: "Спільна",
      amount: "1200.00",
      note: null,
    },
    {
      id: "e3",
      spentOn: "2026-11-12",
      categoryId: "c3",
      category: "Паливо",
      kind: "expense",
      locationId: null,
      place: "Спільна",
      amount: "1500.00",
      note: null,
    },
  ],
};

const FIXED: FixedPageData = {
  ...PERIOD,
  categories: CATEGORIES,
  expenses: 9_500_000,
  incomes: 0,
  months: ["2027-02", "2027-01", "2026-12", "2026-11", "2026-10"],
  items: [
    {
      category: CATEGORIES[0]!,
      total: 9_500_000,
      places: [
        { locationId: "preview-kyiv", name: "Київ", amount: "60000.00", hasHistory: true },
        { locationId: "preview-lviv", name: "Львів", amount: "35000.00", hasHistory: true },
        { locationId: null, name: "Спільна", amount: null, hasHistory: false },
      ],
      history: [
        {
          id: "h2",
          month: "2026-11",
          place: "Київ",
          previous: "50000.00",
          amount: "60000.00",
          reason: "Новий працівник цеху",
          author: "Тестовий власник",
          createdAt: "2026-11-02T09:00:00.000Z",
          canDelete: true,
        },
        {
          id: "h1",
          month: "2026-10",
          place: "Київ",
          previous: null,
          amount: "50000.00",
          reason: null,
          author: "Тестовий власник",
          createdAt: "2026-10-01T09:00:00.000Z",
          canDelete: true,
        },
      ],
    },
    {
      category: CATEGORIES[1]!,
      total: 0,
      places: [
        { locationId: "preview-kyiv", name: "Київ", amount: null, hasHistory: false },
        { locationId: "preview-lviv", name: "Львів", amount: null, hasHistory: false },
        { locationId: null, name: "Спільна", amount: null, hasHistory: false },
      ],
      history: [],
    },
  ],
};

/** Екран «Фінрезультат → Змінні витрати» з вигаданими даними (лише для `/ui-kit`). */
export function FinanceExpensesPreview({ formAction }: { formAction: FormAction }) {
  return (
    <VariableExpensesContent
      data={VARIABLE}
      actions={{
        add: formAction,
        update: formAction,
        remove: formAction,
        addCategory: formAction,
        updateCategory: formAction,
        deleteCategory: formAction,
      }}
    />
  );
}

/** Екран «Фінрезультат → Постійні витрати» з вигаданими даними (лише для `/ui-kit`). */
export function FinanceFixedPreview({ formAction }: { formAction: FormAction }) {
  return (
    <FixedExpensesContent
      data={FIXED}
      actions={{
        setAmounts: formAction,
        deleteAmount: formAction,
        addCategory: formAction,
        updateCategory: formAction,
        deleteCategory: formAction,
      }}
    />
  );
}

/** Екран «Фінрезультат → Звіт» з вигаданими даними (лише для `/ui-kit`). */
export function FinanceReportPreview({ formAction }: { formAction: FormAction }) {
  return <ReportContent data={MONTH} currency="uah" setUsdRate={formAction} />;
}

/** Екран «Фінрезультат → Місяць» з вигаданими даними (лише для `/ui-kit`). */
export function FinanceMonthPreview({ formAction }: { formAction: FormAction }) {
  return (
    <MonthPageContent
      data={MONTH}
      actions={{
        setUsdRate: formAction,
        setCommissionRate: formAction,
        close: formAction,
        reopen: formAction,
      }}
    />
  );
}

/** Екран «Фінрезультат» з вигаданими даними (лише для `/ui-kit`). */
export default function FinancePreview({ formAction }: { formAction: FormAction }) {
  return (
    <FinancePageContent
      data={DATA}
      actions={{
        addReceipt: formAction,
        addWriteoff: formAction,
        setStock: formAction,
        setNorm: formAction,
        deleteReceipt: formAction,
        deleteWriteoff: formAction,
        deleteAdjustment: formAction,
        deleteNorm: formAction,
      }}
    />
  );
}
