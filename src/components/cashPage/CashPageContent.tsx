import { INLINE_HINTS, SCREEN_HINTS } from "@/constants/hints";
import type { CashDay } from "@/server/cash";
import { formatMoney } from "@/utils/formatNumber";
import { parseDecimal } from "@/utils/orderMath";
import EmptyState from "../shared/emptyState/EmptyState";
import ExportButton from "../shared/export/ExportButton";
import ScreenHint from "../shared/hint/ScreenHint";
import Notification from "../shared/notification/Notification";
import SubTitle from "../shared/titles/SubTitle";
import Text from "../shared/texts/Text";
import ProductionDayNav from "../productionPage/ProductionDayNav";
import RowList from "../shared/rowList/RowList";
import CashOrderCard from "./CashOrderCard";
import type { CashActions } from "./cashTypes";
import CashSummary from "./CashSummary";

interface CashPageContentProps {
  day: CashDay;
  /** Сьогоднішня дата `YYYY-MM-DD`. */
  today: string;
  /** Власник і старший локації записують готівку. */
  canRecord: boolean;
  /** Сторно лише власник. */
  canReverse: boolean;
  /** Є право на експорт у Excel (власник, менеджер, бухгалтер, D92). */
  canExport: boolean;
  actions: CashActions;
}

/**
 * Екран «Готівка» (B6, ТЗ 6.6): день, підсумок «мало надійти / внесено / різниця» і замовлення з
 * готівковою оплатою зі сумою до сплати, прийнятим і формою «Прийнято готівку». Власник і старший
 * локації записують, власник ще й сторнує помилки, менеджер і бухгалтер дивляться. Старший локації
 * бачить лише свою локацію й лише суми до сплати (D68).
 */
export default function CashPageContent({
  day,
  today,
  canRecord,
  canReverse,
  canExport,
  actions,
}: CashPageContentProps) {
  return (
    <div className="flex flex-col gap-6">
      <ProductionDayNav date={day.date} today={today} path="/cash" label="День готівки" />
      <CashSummary summary={day.summary} />
      <ScreenHint placement="header" hint={SCREEN_HINTS.cash} />
      {canExport ? (
        <ExportButton placement="header" list="cash" hint={INLINE_HINTS.exportCash} />
      ) : null}
      {canRecord ? null : (
        <Notification variant="info">
          Готівку записують старший локації й власник. Тут її можна лише переглядати.
        </Notification>
      )}

      <section aria-label="Замовлення з готівкою" className="flex flex-col gap-3">
        {day.orders.length === 0 ? (
          <>
            <SubTitle>Замовлення з готівкою</SubTitle>
            <EmptyState
              title={
                day.date === today
                  ? "На сьогодні замовлень з готівкою немає"
                  : "На цей день замовлень з готівкою немає"
              }
              description="Тут з'являються підтверджені замовлення зі способом оплати «Готівка»."
            />
          </>
        ) : (
          // Назва розділу з лічильником сірим і перемикач вигляду в одному рядку (D327).
          <RowList
            label="Замовлення з готівкою"
            storageKey="cash"
            toolbar={
              <SubTitle className="flex items-baseline gap-2">
                Замовлення з готівкою
                <Text as="span" variant="muted">
                  {day.orders.length} замовл.
                </Text>
              </SubTitle>
            }
          >
            {day.orders.map((order) => (
              <CashOrderCard
                key={order.id}
                order={order}
                canRecord={canRecord}
                canReverse={canReverse}
                showLocation={day.locationId === null}
                actions={actions}
              />
            ))}
          </RowList>
        )}
      </section>

      {/* Не сплачено за минулі дні (D348), як у прототипі: ті самі картки, з датою замовлення. */}
      {day.overdue.length > 0 ? (
        <section aria-label="Не сплачено за минулі дні" className="flex flex-col gap-3">
          <RowList
            label="Не сплачено за минулі дні"
            storageKey="cash"
            toolbar={
              <SubTitle className="flex flex-wrap items-baseline gap-x-2">
                Не сплачено за минулі дні
                <Text as="span" variant="muted">
                  {day.overdue.length} замовл. ·{" "}
                  {formatMoney(
                    day.overdue.reduce((sum, order) => sum + parseDecimal(order.remainingSum), 0),
                  )}
                </Text>
              </SubTitle>
            }
          >
            {day.overdue.map((order) => (
              <CashOrderCard
                key={order.id}
                order={order}
                canRecord={canRecord}
                canReverse={canReverse}
                showLocation={day.locationId === null}
                showDate
                actions={actions}
              />
            ))}
          </RowList>
        </section>
      ) : null}
    </div>
  );
}
