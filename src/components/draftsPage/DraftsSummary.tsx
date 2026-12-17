import type { IntakeDraft } from "@/server/intake/drafts";
import { formatNumber } from "@/utils/formatNumber";
import { pluralUk } from "@/utils/plural";
import KpiCard from "../shared/cards/KpiCard";
import KpiGrid from "../shared/cards/KpiGrid";
import Tag from "../shared/chips/Tag";
import ChatIcon from "../shared/icons/ChatIcon";

/**
 * Ряд карток над чернетками (D353), як у прототипі: лід у заявках (Telegram і сайт), скільки заявок
 * чекає, скільки з неясними полями й без визначеного клієнта.
 */
export default function DraftsSummary({ drafts }: { drafts: IntakeDraft[] }) {
  const kg = drafts.reduce((sum, draft) => sum + Number(draft.kgSold), 0);
  const telegram = drafts.filter((draft) => draft.source === "telegram").length;
  const unclear = drafts.filter((draft) => draft.unclear.length > 0).length;
  const withoutClient = drafts.filter((draft) => draft.isPlaceholder).length;
  return (
    <KpiGrid label="Підсумок чернеток">
      <KpiCard accent mark={<ChatIcon />} label="Чернетки · лід" value={formatNumber(kg)} unit="кг">
        <Tag variant="glass">Telegram · {telegram}</Tag>
        <Tag variant="glass">Сайт · {drafts.length - telegram}</Tag>
      </KpiCard>
      <KpiCard
        label="Заявок"
        value={formatNumber(drafts.length)}
        sub={`${pluralUk(drafts.length, ["чекає", "чекають", "чекають"])} підтвердження`}
      />
      <KpiCard label="Неясно" value={formatNumber(unclear)} sub="треба доповнити" />
      <KpiCard
        isOptional
        label="Без клієнта"
        value={formatNumber(withoutClient)}
        sub={withoutClient > 0 ? "визначте клієнта" : "усіх визначено"}
      />
    </KpiGrid>
  );
}
