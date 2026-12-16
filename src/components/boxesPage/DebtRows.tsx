import type { BoxDebtRow } from "@/server/box-debts";
import { boxWord, debtReminderText } from "@/utils/boxDebtText";
import { formatIsoDate } from "@/utils/isoDate";
import Tag from "../shared/chips/Tag";
import BoxIcon from "../shared/icons/BoxIcon";
import RowItem from "../shared/rowList/RowItem";
import RowList from "../shared/rowList/RowList";
import CopyTextButton from "./CopyTextButton";

interface DebtRowsProps {
  rows: BoxDebtRow[];
  /** Показувати клієнта (на картці клієнта він відомий, тож там не потрібен). */
  showClient?: boolean;
}

/** Рядки боргів: тип, кількість, найдавніший день, скільки днів, «Нагадати» копіює текст. */
export default function DebtRows({ rows, showClient = true }: DebtRowsProps) {
  const items = rows.map((row) => (
    <RowItem
      key={`${row.clientId}:${row.boxTypeId}`}
      avatar={<BoxIcon className="size-4.5" />}
      title={showClient ? row.clientName : row.boxTypeName}
      href={showClient ? `/clients/${row.clientId}?tab=boxes` : undefined}
      lines={[
        `${showClient ? `${row.boxTypeName} · ` : ""}${row.total} ${boxWord(row.total)}${
          row.oldestDay
            ? ` · з ${formatIsoDate(row.oldestDay)}${row.days !== null ? `, ${row.days} дн.` : ""}`
            : ""
        }`,
      ]}
      side={
        <>
          {row.legacyCount > 0 ? <Tag>за таблицею: {row.legacyCount}</Tag> : null}
          <CopyTextButton text={debtReminderText(row)}>Нагадати</CopyTextButton>
        </>
      }
    />
  ));
  // На екрані «Бокси» список з перемикачем вигляду; на картці клієнта просто картки.
  return showClient ? (
    <RowList label="Борги по боксах" storageKey="box">
      {items}
    </RowList>
  ) : (
    <ul className="flex flex-col gap-3">{items}</ul>
  );
}
