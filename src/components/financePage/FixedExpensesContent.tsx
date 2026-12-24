import type { FixedItem, FixedPageData } from "@/server/finance/expenses";
import { formatDateTime } from "@/utils/formatDate";
import { formatMoney } from "@/utils/formatNumber";
import { monthTitle } from "@/utils/month";
import type { FormAction } from "../clientsPage/clientActions";
import KpiCard from "../shared/cards/KpiCard";
import Tag from "../shared/chips/Tag";
import EmptyState from "../shared/emptyState/EmptyState";
import PencilIcon from "../shared/icons/PencilIcon";
import ModalButton from "../shared/modal/ModalButton";
import Notification from "../shared/notification/Notification";
import RowItem from "../shared/rowList/RowItem";
import RowList from "../shared/rowList/RowList";
import RowMenu from "../shared/rowList/RowMenu";
import CategoriesSection, { CategorySettings } from "./CategoriesSection";
import FinanceTabs from "./FinanceTabs";
import FixedAmountForm from "./FixedAmountForm";
import { changeTitle, uah } from "./fixedChange";
import FixedHistory from "./FixedHistory";
import MonthNav from "./MonthNav";

export interface FixedActions {
  setAmounts: FormAction;
  deleteAmount: FormAction;
  addCategory: FormAction;
  updateCategory: FormAction;
  deleteCategory: FormAction;
}

interface FixedExpensesContentProps {
  data: FixedPageData;
  actions: FixedActions;
}

/** Під назвою: суми по містах, а коли їх дві й більше або запланована зміна, видно кожну. */
function lines(item: FixedItem, month: string) {
  const active = item.places.filter((place) => Number(place.amount ?? 0) > 0);
  const planned = item.history.filter((change) => change.month > month);
  return [
    active.length === 0
      ? "Суму не вказано"
      : active.map((place) => `${place.name} ${uah(place.amount!)}`).join(" · "),
    ...planned.map((change) => `${monthTitle(change.month)}, ${changeTitle(change)}`),
  ];
}

/**
 * Екран «Фінрезультат → Постійні витрати» (D373): суми, що самі діють щомісяця. Зміна вноситься з
 * потрібного місяця й з причиною, історія лишається під статтею.
 */
export default function FixedExpensesContent({ data, actions }: FixedExpensesContentProps) {
  const { month, closedAt, items, months } = data;
  return (
    <div className="flex flex-col gap-5">
      <FinanceTabs active="fixed" />
      <MonthNav path="/finance/fixed" month={month} currentMonth={data.currentMonth} />

      {closedAt ? (
        <Notification variant="success">
          Місяць закрито {formatDateTime(new Date(closedAt))}: його цифри зафіксовано.
        </Notification>
      ) : null}

      <KpiCard
        accent
        label={`Постійні витрати, ${monthTitle(month).toLocaleLowerCase("uk")}`}
        value={formatMoney(data.expenses / 100)}
        sub={
          data.incomes > 0
            ? `Постійні доходи ${formatMoney(data.incomes / 100)}`
            : "Переходять у наступний місяць самі"
        }
      />

      {items.length === 0 ? (
        <EmptyState title="Постійних статей ще немає" />
      ) : (
        <RowList label="Постійні витрати" storageKey="finance-fixed" isSwitchHidden>
          {items.map((item) => {
            const canChange = item.category.isFixed && item.category.isActive;
            return (
              <RowItem
                key={item.category.id}
                title={item.category.name}
                lines={lines(item, month)}
                end={item.total === 0 ? undefined : { value: formatMoney(item.total / 100) }}
                side={item.category.kind === "income" ? <Tag variant="green">Дохід</Tag> : null}
                action={
                  <>
                    {item.history.length > 0 ? (
                      <ModalButton
                        label="Історія"
                        title={item.category.name}
                        subtitle="Історія змін"
                        buttonVariant="ghost"
                        buttonSize="sm"
                      >
                        <FixedHistory changes={item.history} deleteAction={actions.deleteAmount} />
                      </ModalButton>
                    ) : null}
                    {canChange ? (
                      <ModalButton
                        label={item.history.length > 0 ? "Змінити" : "Вказати суму"}
                        title={item.category.name}
                        buttonSize="sm"
                      >
                        <FixedAmountForm
                          action={actions.setAmounts}
                          item={item}
                          month={month}
                          months={months}
                        />
                      </ModalButton>
                    ) : null}
                  </>
                }
                menu={
                  <RowMenu
                    items={[
                      {
                        label: "Редагувати статтю",
                        icon: <PencilIcon />,
                        modal: {
                          title: item.category.name,
                          content: (
                            <CategorySettings
                              category={item.category}
                              updateAction={actions.updateCategory}
                              deleteAction={actions.deleteCategory}
                            />
                          ),
                        },
                      },
                    ]}
                  />
                }
              />
            );
          })}
        </RowList>
      )}

      <CategoriesSection
        isFixed
        categories={data.categories}
        addAction={actions.addCategory}
        updateAction={actions.updateCategory}
        deleteAction={actions.deleteCategory}
      />
    </div>
  );
}
