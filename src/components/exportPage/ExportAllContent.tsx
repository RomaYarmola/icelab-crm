import type { ExportHistoryItem } from "@/server/export-history";
import { formatDateTime } from "@/utils/formatDate";
import Card from "../shared/cards/Card";
import ExportButton from "../shared/export/ExportButton";
import RowItem from "../shared/rowList/RowItem";
import RowList from "../shared/rowList/RowList";
import MainLink from "../shared/links/MainLink";
import Notification from "../shared/notification/Notification";
import Text from "../shared/texts/Text";
import SectionTitle from "../shared/titles/SectionTitle";

interface ExportAllContentProps {
  /** Роль бачить журнал змін (там видно, хто й коли вивантажував). */
  canSeeJournal: boolean;
  /** Останні вивантаження з журналу експортів (D322); є лише разом із доступом до журналу. */
  history?: ExportHistoryItem[];
}

/**
 * Екран «Експорт усього» (B8, D94): одна книга Excel з аркушем на кожну робочу таблицю. Це ручна
 * копія даних для перегляду, а не резервна копія бази. Поруч останні вивантаження з журналу (D322).
 */
export default function ExportAllContent({ canSeeJournal, history }: ExportAllContentProps) {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
      <div className="flex flex-col gap-4">
        <Text variant="muted">
          Уся база одним файлом Excel: окремий аркуш для клієнтів, контактів, адрес, цін, замовлень,
          позицій, історії статусів, змін цін, готівки, боксів (бокси, події, старі борги),
          довідників і налаштувань. Акаунтів, паролів і ключів у файлі немає.
        </Text>
        <Notification variant="info" title="Це не резервна копія">
          Файл зручний, щоб переглянути чи порахувати дані в Excel. Відновити з нього систему не
          можна: для цього призначені резервні копії бази.
        </Notification>
        <div className="flex flex-col gap-2">
          <SectionTitle>Вивантажити</SectionTitle>
          <ExportButton list="all" withPageFilters={false} variant="fill" size="md">
            Експорт даних в Excel
          </ExportButton>
          <Text variant="muted">
            Файл готується кілька секунд. Кожне вивантаження записується в журнал.
          </Text>
        </div>
      </div>
      {canSeeJournal ? (
        <Card as="section" aria-labelledby="export-history" className="flex flex-col gap-3">
          <SectionTitle id="export-history">Хто й коли вивантажував</SectionTitle>
          {history && history.length > 0 ? (
            <RowList label="Останні вивантаження" storageKey="export-history" isSwitchHidden>
              {history.map((item) => (
                <RowItem
                  key={item.id}
                  avatar={item.authorName.slice(0, 1)}
                  title={item.authorName}
                  lines={[
                    `${item.kindLabel} · ${formatDateTime(new Date(item.createdAt))}`,
                    `Рядків: ${item.rowCount.toLocaleString("uk-UA")}`,
                  ]}
                />
              ))}
            </RowList>
          ) : (
            <Text variant="muted">Ще ніхто нічого не вивантажував.</Text>
          )}
          <MainLink href="/audit?section=exports" className="w-fit">
            Журнал вивантажень
          </MainLink>
        </Card>
      ) : null}
    </div>
  );
}
