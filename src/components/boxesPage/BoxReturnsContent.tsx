import { SCREEN_HINTS } from "@/constants/hints";
import type { PostReturn, PostReturnGroup } from "@/server/np/return-list";
import { formatIsoDate } from "@/utils/isoDate";
import Tag from "../shared/chips/Tag";
import EmptyState from "../shared/emptyState/EmptyState";
import ScreenHint from "../shared/hint/ScreenHint";
import BoxIcon from "../shared/icons/BoxIcon";
import SectionTitle from "../shared/titles/SectionTitle";
import BoxesTabs from "./BoxesTabs";
import RowItem from "../shared/rowList/RowItem";
import RowList from "../shared/rowList/RowList";
import CopyTextButton from "./CopyTextButton";

interface BoxReturnsContentProps {
  groups: PostReturnGroup[];
  showRegistry: boolean;
  /** Вкладка «Застави» (D365): ролі, що бачать суми. */
  showDeposits?: boolean;
  production: boolean;
  /** Назва клієнта веде на картку лише тим, хто бачить клієнтів. */
  canOpenClient: boolean;
}

const STATE_LABELS: Record<PostReturn["state"], string> = {
  waiting: "Чекає на відділенні",
  transit: "В дорозі",
  registered: "Оформлено, ще не відправлено",
};

/** «Бокси → Чекають на пошті» (B17, D224): повернення боксів Новою Поштою окремо по містах. */
export default function BoxReturnsContent({
  groups,
  showRegistry,
  showDeposits = false,
  production,
  canOpenClient,
}: BoxReturnsContentProps) {
  return (
    <div className="flex flex-col gap-5">
      <BoxesTabs
        active="returns"
        showRegistry={showRegistry}
        production={production}
        showDeposits={showDeposits}
      />
      <ScreenHint placement="header" hint={SCREEN_HINTS.boxReturns} />
      {groups.length === 0 ? (
        <EmptyState
          icon={<BoxIcon />}
          title="На пошті нічого не чекає"
          description="Тут з'являться «легкі повернення» за накладними, створеними в CRM. Бокси, повернені звичайною відправкою, сюди не потрапляють."
        />
      ) : (
        groups.map((group, index) => (
          <section
            key={group.locationId}
            aria-labelledby={`returns-${group.locationId}`}
            className="flex flex-col gap-3"
          >
            <RowList
              label={`На пошті: ${group.locationName}`}
              storageKey="box"
              isSwitchHidden={index > 0}
              toolbar={
                <SectionTitle id={`returns-${group.locationId}`}>
                  {group.locationName} · {group.items.length}
                </SectionTitle>
              }
            >
              {group.items.map((item) => (
                <ReturnRow key={item.id} item={item} canOpenClient={canOpenClient} />
              ))}
            </RowList>
          </section>
        ))
      )}
    </div>
  );
}

function ReturnRow({ item, canOpenClient }: { item: PostReturn; canOpenClient: boolean }) {
  const warehouse =
    item.warehouseName ?? (item.warehouseNumber ? `Відділення №${item.warehouseNumber}` : null);
  return (
    <RowItem
      avatar={<BoxIcon className="size-4.5" />}
      title={item.clientName}
      href={canOpenClient ? `/clients/${item.clientId}?tab=boxes` : undefined}
      lines={[
        `Замовлення № ${item.orderNumber}${item.boxSummary ? ` · ${item.boxSummary}` : ""}${item.boxCodes.length > 0 ? ` · ${item.boxCodes.join(", ")}` : ""}`,
        <>
          <b className="font-semibold text-navy">{STATE_LABELS[item.state]}</b>
          {item.state === "transit" && item.statusText ? `: ${item.statusText}` : ""}
          {item.city || warehouse ? ` · ${[item.city, warehouse].filter(Boolean).join(", ")}` : ""}
        </>,
        ...(item.paidStorageDay
          ? [
              <span key="storage" className={item.urgent ? "font-semibold text-red-error" : ""}>
                Платне зберігання з {formatIsoDate(item.paidStorageDay)}
              </span>,
            ]
          : []),
        `ТТН ${item.ttnNumber}`,
      ]}
      side={
        <>
          {item.waitingDays !== null ? <Tag>{item.waitingDays} дн.</Tag> : null}
          <CopyTextButton text={item.ttnNumber}>Копіювати номер</CopyTextButton>
        </>
      }
    />
  );
}
