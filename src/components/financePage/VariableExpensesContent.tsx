import type { VariableEntry, VariablePageData } from "@/server/finance/expenses";
import { formatDateTime } from "@/utils/formatDate";
import { formatMoney, formatPrice } from "@/utils/formatNumber";
import { formatIsoDate } from "@/utils/isoDate";
import { monthTitle } from "@/utils/month";
import type { FormAction } from "../clientsPage/clientActions";
import KpiCard from "../shared/cards/KpiCard";
import Tag from "../shared/chips/Tag";
import EmptyState from "../shared/emptyState/EmptyState";
import FinanceIcon from "../shared/icons/FinanceIcon";
import PencilIcon from "../shared/icons/PencilIcon";
import CloseIcon from "../shared/icons/CloseIcon";
import Notification from "../shared/notification/Notification";
import RowItem from "../shared/rowList/RowItem";
import RowList from "../shared/rowList/RowList";
import RowMenu from "../shared/rowList/RowMenu";
import AddExpense from "./AddExpense";
import CategoriesSection from "./CategoriesSection";
import ExpenseForm, { DeleteExpenseForm } from "./ExpenseForm";
import FinanceTabs from "./FinanceTabs";
import MonthNav from "./MonthNav";

export interface VariableActions {
  add: FormAction;
  update: FormAction;
  remove: FormAction;
  addCategory: FormAction;
  updateCategory: FormAction;
  deleteCategory: FormAction;
}

interface VariableExpensesContentProps {
  data: VariablePageData;
  actions: VariableActions;
}

const dateLabel = (entry: VariableEntry) =>
  entry.spentOn === null ? "За місяць, без дати" : formatIsoDate(entry.spentOn);

/**
 * Екран «Фінрезультат → Змінні витрати» (D373): підсумок місяця й записи з датою, статтею, містом,
 * сумою й коментарем. Новий запис додається вікном, як замовлення.
 */
export default function VariableExpensesContent({ data, actions }: VariableExpensesContentProps) {
  const { month, closedAt, entries, categories, places, today } = data;
  // У минулому місяці нова витрата починається з його останнього дня, у поточному із сьогодні.
  const [year, number] = month.split("-").map(Number) as [number, number];
  const defaultDate =
    month === data.currentMonth
      ? today
      : new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);

  return (
    <div className="flex flex-col gap-5">
      <FinanceTabs active="expenses" />
      <MonthNav path="/finance/expenses" month={month} currentMonth={data.currentMonth} />

      {closedAt ? (
        <Notification variant="success">
          Місяць закрито {formatDateTime(new Date(closedAt))}. Щоб змінити витрати, відкрийте його
          на вкладці «Місяць».
        </Notification>
      ) : (
        <AddExpense
          key={month}
          action={actions.add}
          categories={categories}
          places={places}
          defaultDate={defaultDate}
        />
      )}

      <KpiCard
        accent
        label={`Змінні витрати, ${monthTitle(month).toLocaleLowerCase("uk")}`}
        value={formatMoney(data.expenses / 100)}
        sub={[
          ...data.byPlace.map((place) => `${place.name} ${formatMoney(place.kopecks / 100)}`),
          ...(data.incomes > 0 ? [`інші доходи ${formatMoney(data.incomes / 100)}`] : []),
        ].join(" · ")}
      />

      {entries.length === 0 ? (
        <EmptyState
          icon={<FinanceIcon />}
          title="Витрат за цей місяць ще немає"
          description="CO2 й комісійні менеджерів рахуються самі, тут їх вносити не треба."
        />
      ) : (
        <RowList label="Змінні витрати" storageKey="finance-expenses" isSwitchHidden>
          {entries.map((entry) => (
            <RowItem
              key={entry.id}
              title={entry.category}
              lines={[`${dateLabel(entry)} · ${entry.place}`, ...(entry.note ? [entry.note] : [])]}
              end={{
                value: `${entry.kind === "income" ? "+" : ""}${formatPrice(entry.amount)} ₴`,
              }}
              side={entry.kind === "income" ? <Tag variant="green">Дохід</Tag> : null}
              menu={
                closedAt ? null : (
                  <RowMenu
                    items={[
                      {
                        label: "Редагувати",
                        icon: <PencilIcon />,
                        modal: {
                          title: "Виправити запис",
                          content: (
                            <ExpenseForm
                              action={actions.update}
                              categories={categories}
                              places={places}
                              defaultDate={defaultDate}
                              entry={entry}
                            />
                          ),
                        },
                      },
                      {
                        label: "Видалити",
                        icon: <CloseIcon />,
                        isDanger: true,
                        hasSeparator: true,
                        modal: {
                          title: "Видалити запис?",
                          subtitle: `${entry.category}, ${formatPrice(entry.amount)} ₴`,
                          content: <DeleteExpenseForm action={actions.remove} id={entry.id} />,
                        },
                      },
                    ]}
                  />
                )
              }
            />
          ))}
        </RowList>
      )}

      <CategoriesSection
        isFixed={false}
        categories={categories}
        addAction={actions.addCategory}
        updateAction={actions.updateCategory}
        deleteAction={actions.deleteCategory}
      />
    </div>
  );
}
