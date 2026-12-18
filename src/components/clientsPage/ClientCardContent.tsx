import Link from "next/link";
import { CLIENT_TAB_LABELS, CLIENT_TABS, type ClientTab } from "@/constants/clients";
import { INLINE_HINTS } from "@/constants/hints";
import type { ClientFormOptions } from "@/server/client-options";
import type { AuditPage } from "@/server/audit";
import type { ClientCardView } from "@/server/client-views";
import type { DefaultPriceHistoryItem } from "@/server/prices";
import EntityHistory from "../auditPage/EntityHistory";
import Tag from "../shared/chips/Tag";
import ListBackLink from "../shared/links/ListBackLink";
import Notification from "../shared/notification/Notification";
import TabLinks from "../shared/tabs/TabLinks";
import Text from "../shared/texts/Text";
import SectionTitle from "../shared/titles/SectionTitle";
import AddressesTab from "./AddressesTab";
import OwnBoxesTab from "./OwnBoxesTab";
import type { OwnBoxView } from "@/server/client-details";
import AssignRegionForm from "./AssignRegionForm";
import type { ClientCardActions } from "./clientActions";
import ClientForm from "./ClientForm";
import ClientOwnerActions from "./ClientOwnerActions";
import ClientSummary from "./ClientSummary";
import ClientBoxesTab, { type ClientBoxesData } from "./ClientBoxesTab";
import ClientOrdersTab, { type ClientOrdersData } from "./ClientOrdersTab";
import ContactsTab from "./ContactsTab";
import PricesTab from "./PricesTab";

interface ClientCardContentProps {
  client: ClientCardView;
  tab: ClientTab;
  options: ClientFormOptions;
  actions: ClientCardActions;
  permissions: {
    /** Роль змінює клієнтів (власник, менеджер). */
    canWrite: boolean;
    /** Роль змінює ціни клієнта (власник, менеджер). */
    canEditPrices: boolean;
    isOwner: boolean;
  };
  /** Роль бачить вкладку «Історія» (як і «Ціни»: власник, менеджер, бухгалтер). */
  canSeeHistory: boolean;
  /** Історія змін клієнта, завантажена, коли відкрито вкладку «Історія». */
  history: AuditPage | null;
  /** Прайс для порівняння на вкладці «Ціни» (лише ролям з правом на ціни). */
  defaultPrices: DefaultPriceHistoryItem[] | null;
  /** Прайс оренди боксів на сьогодні (вид бокса → ціна), D363; `null` без права на прайс. */
  rentListPrices?: Record<string, string> | null;
  depositListPrices?: Record<string, string> | null;
  /** Міста, для яких задають індивідуальну ціну клієнта (D308). */
  priceLocations: { id: string; name: string }[];
  /** Дані вкладки «Бокси»; `null`, якщо роль боргів не бачить (виробництво). */
  boxes?: ClientBoxesData | null;
  /** Дані вкладки «Замовлення» (D244); `null`, якщо роль замовлень не бачить, або вкладку не відкрито. */
  orders?: ClientOrdersData | null;
  /** Роль бачить замовлення: тоді є вкладка «Замовлення». */
  canSeeOrders?: boolean;
  /** Роль створює замовлення (посилання «Нове замовлення» на вкладці). */
  canCreateOrders?: boolean;
  /** Бокси клієнта для вкладки «Бокси клієнта» (D164). */
  ownBoxes?: OwnBoxView[];
  /** Сьогоднішня дата `YYYY-MM-DD`. */
  today: string;
  /** Клієнта щойно створено або об'єднано: показуємо підтвердження. */
  notice?: "created" | "merged";
  /** Адреса вкладки. Типово справжня картка; каталог `/ui-kit` підставляє свою, щоб лишатись у собі. */
  tabHref?: (tab: ClientTab) => string;
}

/**
 * Картка клієнта: заголовок, вкладки «Основне», «Замовлення», «Контакти», «Адреси» і «Ціни». Вкладка «Ціни» є лише
 * в ролей з правом на ціни: старший локації її не бачить, ціни до нього навіть не доходять із
 * сервера. Видалений клієнт відкривається лише для перегляду.
 */
export default function ClientCardContent({
  client,
  tab,
  options,
  actions,
  permissions,
  defaultPrices,
  rentListPrices = null,
  depositListPrices = null,
  priceLocations,
  canSeeHistory,
  history,
  boxes = null,
  orders = null,
  canSeeOrders = false,
  canCreateOrders = false,
  ownBoxes = [],
  today,
  notice,
  tabHref = (id) => (id === "main" ? `/clients/${client.id}` : `/clients/${client.id}?tab=${id}`),
}: ClientCardContentProps) {
  const canSeePrices = client.prices !== undefined;
  const canEdit = permissions.canWrite && !client.isDeleted;
  const tabs = CLIENT_TABS.filter(
    (id) =>
      (id !== "prices" || canSeePrices) &&
      (id !== "orders" || canSeeOrders) &&
      (id !== "history" || canSeeHistory) &&
      (id !== "boxes" || boxes !== null),
  );
  const activeTab = tabs.includes(tab) ? tab : "main";
  const details = [client.statusName, client.managerName].filter(Boolean).join(" · ");

  return (
    <div className="flex flex-col gap-6">
      <ListBackLink list="clients">Клієнти</ListBackLink>

      {notice === "created" ? (
        <Notification variant="success">Клієнта створено. Його код: {client.code}.</Notification>
      ) : null}
      {notice === "merged" ? (
        <Notification variant="success">Клієнтів об’єднано. Дубль приховано.</Notification>
      ) : null}
      {client.isDeleted ? (
        <Notification variant="warning">
          {client.mergedIntoId ? (
            <>
              Клієнта об’єднано з{" "}
              <Link href={`/clients/${client.mergedIntoId}`} className="font-semibold underline">
                іншим клієнтом
              </Link>
              .
            </>
          ) : (
            "Клієнта видалено: він прихований зі списку."
          )}
        </Notification>
      ) : null}

      <section aria-labelledby="client-title" className="flex flex-col gap-1">
        <div className="flex items-start justify-between gap-3">
          <SectionTitle id="client-title" className="min-w-0 break-words">
            {client.name}
          </SectionTitle>
          <Tag className="shrink-0">{client.code}</Tag>
        </div>
        {details ? <Text variant="muted">{details}</Text> : null}
      </section>

      <TabLinks
        label="Розділи картки клієнта"
        activeId={activeTab}
        items={tabs.map((id) => ({
          id,
          label: CLIENT_TAB_LABELS[id],
          href: tabHref(id),
        }))}
      />

      {activeTab === "main" ? (
        <div className="flex flex-col gap-6">
          {canEdit ? (
            <ClientForm
              // Після збереження сервер віддає нові дані: ключ перестворює форму зі свіжими значеннями.
              key={String(client.updatedAt)}
              mode="edit"
              clientId={client.id}
              code={client.code}
              options={options}
              defaults={{
                name: client.name,
                regionPrefix: "",
                phone: "",
                contactName: "",
                legalType: client.legalType ?? "",
                usualPaymentKind:
                  client.usualPaymentKind && client.usualPaymentKind !== "unknown"
                    ? client.usualPaymentKind
                    : "",
                edrpou: client.edrpou ?? "",
                iceTypeId: client.iceTypeId ?? "",
                applicationId: client.applicationId ?? "",
                statusId: client.statusId ?? "",
                managerId: client.managerId ?? "",
                sourceId: client.sourceId ?? "",
                defaultBoxTypeId: client.defaultBoxTypeId ?? "",
                markupPercentOverride:
                  client.markupPercentOverride === null
                    ? ""
                    : String(Number(client.markupPercentOverride)),
                inactiveDaysThreshold:
                  client.inactiveDaysThreshold === null ? "" : String(client.inactiveDaysThreshold),
                isOneTime: client.isOneTime ? "on" : "",
                fractionalKg: client.fractionalKg ? "on" : "",
                notes: client.notes ?? "",
              }}
              action={actions.update}
              submitLabel="Зберегти зміни"
            />
          ) : (
            <ClientSummary client={client} />
          )}
          {canEdit && /^[0-9]+$/.test(client.code) ? (
            <AssignRegionForm
              clientId={client.id}
              regions={options.regions}
              action={actions.assignRegion}
            />
          ) : null}
          {permissions.isOwner && !client.isPlaceholder ? (
            <ClientOwnerActions
              clientId={client.id}
              isDeleted={client.isDeleted}
              mergedIntoId={client.mergedIntoId}
              actions={actions}
            />
          ) : null}
        </div>
      ) : null}

      {activeTab === "orders" && orders ? (
        <ClientOrdersTab
          clientId={client.id}
          data={orders}
          canCreate={canCreateOrders && !client.isDeleted}
        />
      ) : null}

      {activeTab === "contacts" ? (
        <ContactsTab
          clientId={client.id}
          contacts={client.contacts}
          actions={actions}
          canEdit={canEdit}
        />
      ) : null}

      {activeTab === "addresses" ? (
        <AddressesTab
          clientId={client.id}
          addresses={client.addresses}
          actions={actions}
          canEdit={canEdit}
        />
      ) : null}

      {activeTab === "own_boxes" ? (
        <OwnBoxesTab clientId={client.id} boxes={ownBoxes} actions={actions} canEdit={canEdit} />
      ) : null}

      {activeTab === "boxes" && boxes ? (
        <ClientBoxesTab clientId={client.id} data={boxes} readOnly={client.isDeleted} />
      ) : null}

      {activeTab === "history" && history ? (
        <EntityHistory
          page={history}
          titleId="client-history"
          description={INLINE_HINTS.clientHistory}
        />
      ) : null}

      {activeTab === "prices" && client.prices ? (
        <PricesTab
          clientId={client.id}
          prices={client.prices}
          defaults={defaultPrices ?? []}
          locations={priceLocations}
          iceTypes={options.iceTypes}
          today={today}
          canEdit={canEdit && permissions.canEditPrices}
          action={actions.changePrice}
          boxRentPrice={client.boxRentPrice ?? null}
          rentListPrices={rentListPrices}
          noBoxDeposit={client.noBoxDeposit ?? false}
          depositListPrices={depositListPrices}
          rentBoxTypes={options.boxTypes.filter(
            (type) => !type.isClientOwned && type.kind !== "dewar",
          )}
          rentAction={actions.changeRentPrice}
        />
      ) : null}
    </div>
  );
}
