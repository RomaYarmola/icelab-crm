import type { ExportHistoryItem } from "@/server/export-history";
import { getInitial } from "@/utils/initials";
import { formatDateTime } from "@/utils/formatDate";
import ButtonLink from "../shared/buttons/ButtonLink";
import Card from "../shared/cards/Card";
import { getCardClassName } from "../shared/cards/cardStyles";
import ExportButton from "../shared/export/ExportButton";
import BoxIcon from "../shared/icons/BoxIcon";
import CashIcon from "../shared/icons/CashIcon";
import ClientsIcon from "../shared/icons/ClientsIcon";
import DownloadIcon from "../shared/icons/DownloadIcon";
import FinanceIcon from "../shared/icons/FinanceIcon";
import HistoryIcon from "../shared/icons/HistoryIcon";
import OrdersIcon from "../shared/icons/OrdersIcon";
import ParcelIcon from "../shared/icons/ParcelIcon";
import PaymentsIcon from "../shared/icons/PaymentsIcon";
import PriceIcon from "../shared/icons/PriceIcon";
import RowItem from "../shared/rowList/RowItem";
import RowList from "../shared/rowList/RowList";
import Notification from "../shared/notification/Notification";
import Text from "../shared/texts/Text";
import SectionTitle from "../shared/titles/SectionTitle";

interface ExportAllContentProps {
  /** Роль бачить журнал змін (там видно, хто й коли вивантажував). */
  canSeeJournal: boolean;
  /** Останні вивантаження з журналу експортів (D322); є лише разом із доступом до журналу. */
  history?: ExportHistoryItem[];
}

/** Розділи файлу на екрані: що реально лежить в аркушах `exportEverything` (D335). */
const EXPORT_PARTS = [
  {
    title: "Замовлення",
    description: "позиції, історія статусів, зміни ціни, тара",
    Icon: OrdersIcon,
  },
  { title: "Клієнти", description: "картки, контакти, адреси, ціни клієнтів", Icon: ClientsIcon },
  { title: "Оплати", description: "рахунки, платежі й зіставлення", Icon: PaymentsIcon },
  { title: "Готівка", description: "внесення готівки за замовленнями", Icon: CashIcon },
  { title: "Бокси", description: "реєстр боксів, події, старі борги", Icon: BoxIcon },
  { title: "Прайс", description: "ціни на лід, товари й їхні ціни", Icon: PriceIcon },
  { title: "Фінрезультат", description: "CO2, статті, суми, закриті місяці", Icon: FinanceIcon },
  {
    title: "Накладні й довідники",
    description: "ТТН, повернення НП, заявки, довідники",
    Icon: ParcelIcon,
  },
];

/**
 * Екран «Експорт усього» (B8, D94): одна книга Excel з аркушем на кожну робочу таблицю. Це ручна
 * копія даних для перегляду, а не резервна копія бази. Поруч останні вивантаження з журналу (D322).
 */
export default function ExportAllContent({ canSeeJournal, history }: ExportAllContentProps) {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
      {/* Одна картка, як у прототипі (D335): заголовок зі значком, сітка розділів файлу, кнопка. */}
      <Card as="section" aria-labelledby="export-all" className="flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-ice text-blue">
            <DownloadIcon className="size-5" />
          </span>
          <div className="flex flex-col gap-0.5">
            <SectionTitle id="export-all">Усі дані CRM одним файлом</SectionTitle>
            <Text variant="muted">Excel-файл, де кожна таблиця — окремий аркуш.</Text>
          </div>
        </div>
        <ul aria-label="Що є у файлі" className="grid gap-2 sm:grid-cols-2">
          {EXPORT_PARTS.map(({ title, description, Icon }) => (
            <li
              key={title}
              className={getCardClassName({
                tone: "muted",
                className: "flex items-start gap-3 py-3",
              })}
            >
              <Icon className="mt-0.5 size-4 shrink-0 text-blue" />
              <span className="flex flex-col">
                <span className="text-body font-semibold text-navy">{title}</span>
                <Text as="span" variant="muted" className="text-small">
                  {description}
                </Text>
              </span>
            </li>
          ))}
        </ul>
        <Notification variant="info" title="Це не резервна копія">
          Файл зручний для звітів і перевірок, але відновити з нього CRM не вийде. Акаунтів, паролів
          і ключів у файлі немає.
        </Notification>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <ExportButton list="all" withPageFilters={false} variant="fill" size="md">
            Експорт даних в Excel
          </ExportButton>
          <Text variant="muted">Файл готується кілька секунд, вивантаження пишеться в журнал.</Text>
        </div>
      </Card>
      {canSeeJournal ? (
        <Card as="section" aria-labelledby="export-history" className="flex flex-col gap-3">
          <SectionTitle id="export-history">Хто й коли вивантажував</SectionTitle>
          {history && history.length > 0 ? (
            <RowList label="Останні вивантаження" storageKey="export-history" isSwitchHidden>
              {history.map((item) => (
                <RowItem
                  key={item.id}
                  avatar={getInitial(item.authorName)}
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
          <ButtonLink
            href="/audit?section=exports"
            variant="outline"
            size="sm"
            icon={<HistoryIcon className="size-4" />}
            className="self-start"
          >
            Журнал вивантажень
          </ButtonLink>
        </Card>
      ) : null}
    </div>
  );
}
