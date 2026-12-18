import type { BoxDebtRow, LegacyDebtItem } from "@/server/box-debts";
import { formatIsoDate } from "@/utils/isoDate";
import { INLINE_HINTS, SCREEN_HINTS } from "@/constants/hints";
import ExportButton from "../shared/export/ExportButton";
import ScreenHint from "../shared/hint/ScreenHint";
import type { FormAction } from "../clientsPage/clientActions";
import BoxIcon from "../shared/icons/BoxIcon";
import Disclosure from "../shared/disclosure/Disclosure";
import EmptyState from "../shared/emptyState/EmptyState";
import Text from "../shared/texts/Text";
import SectionTitle from "../shared/titles/SectionTitle";
import BoxesTabs from "./BoxesTabs";
import RowItem from "../shared/rowList/RowItem";
import RowList from "../shared/rowList/RowList";
import DebtRows from "./DebtRows";
import { ResolveLegacyForm } from "./LegacyDebtForms";

interface BoxDebtsContentProps {
  rows: BoxDebtRow[];
  legacy: LegacyDebtItem[];
  showRegistry: boolean;
  /** Вкладка «Застави» (D365): ролі, що бачать суми. */
  showDeposits?: boolean;
  /** Роль закриває старі борги (власник, старший локації). */
  canResolve: boolean;
  resolveAction: FormAction;
  canExport: boolean;
}

/**
 * «Бокси → Борги» (ТЗ 6.7, D113): хто скільки боксів винен, з якого дня, «Нагадати» копіює текст.
 * Нижче старі борги «за таблицею» з кнопкою «Закрити». Додають їх на картці клієнта.
 */
export default function BoxDebtsContent({
  rows,
  legacy,
  showRegistry,
  showDeposits = false,
  canResolve,
  resolveAction,
  canExport,
}: BoxDebtsContentProps) {
  return (
    <div className="flex flex-col gap-5">
      <BoxesTabs active="debts" showRegistry={showRegistry} showDeposits={showDeposits} />
      <ScreenHint placement="header" hint={SCREEN_HINTS.boxDebts} />
      {canExport ? (
        <ExportButton placement="header" list="box-debts" hint={INLINE_HINTS.exportBoxDebts} />
      ) : null}
      {rows.length === 0 ? (
        <EmptyState
          icon={<BoxIcon />}
          title="Боргів по боксах немає"
          description="Тут з'являться клієнти, за якими числяться бокси. Старі борги з таблиці додають на картці клієнта, вкладка «Бокси»."
        />
      ) : (
        <DebtRows rows={rows} />
      )}

      {legacy.length > 0 ? (
        <section aria-labelledby="legacy-debts" className="flex flex-col gap-3">
          <SectionTitle id="legacy-debts">Борги за таблицею</SectionTitle>
          <Text variant="muted">
            Бокси без наклейок, які ще в клієнтів. Коли клієнт їх повернув, закрийте борг.
          </Text>
          <RowList label="Борги за таблицею" storageKey="box" isSwitchHidden>
            {legacy.map((item) => (
              <RowItem
                key={item.id}
                avatar={<BoxIcon className="size-4.5" />}
                href={`/clients/${item.clientId}?tab=boxes`}
                title={item.clientName}
                lines={[
                  `${item.boxTypeName} · лишилось ${item.openCount} з ${item.count}${item.sinceDate ? ` · з ${formatIsoDate(item.sinceDate)}` : ""}`,
                  ...(item.sourceRow ? [item.sourceRow] : []),
                ]}
                below={
                  canResolve ? (
                    <Disclosure variant="plain" summary={`Закрити ${item.openCount} шт.`}>
                      <ResolveLegacyForm
                        action={resolveAction}
                        id={item.id}
                        openCount={item.openCount}
                      />
                    </Disclosure>
                  ) : null
                }
              />
            ))}
          </RowList>
        </section>
      ) : null}
    </div>
  );
}
