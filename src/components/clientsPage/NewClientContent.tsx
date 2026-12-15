import type { ClientFormOptions } from "@/server/client-options";
import type { DraftClientData } from "@/server/intake/new-client";
import BackLink from "../shared/links/BackLink";
import ListBackLink from "../shared/links/ListBackLink";
import Text from "../shared/texts/Text";
import SectionTitle from "../shared/titles/SectionTitle";
import type { NewClientActions } from "./clientActions";
import ClientForm, { EMPTY_CLIENT_DEFAULTS } from "./ClientForm";

interface NewClientContentProps {
  options: ClientFormOptions;
  actions: NewClientActions;
  /** Менеджер за замовчуванням: той, хто створює (якщо він у списку менеджерів). */
  defaultManagerId: string;
  /** Чернетка заявки, для якої створюють клієнта: її дані вже стоять у полях (D294). */
  draft?: DraftClientData;
}

/** Екран «Новий клієнт»: область, назва, телефон. Код видається сам. */
export default function NewClientContent({
  options,
  actions,
  defaultManagerId,
  draft,
}: NewClientContentProps) {
  return (
    <div className="flex max-w-xl flex-col gap-6">
      {draft ? (
        <BackLink href={`/orders/${draft.orderId}/edit`}>Чернетка</BackLink>
      ) : (
        <ListBackLink list="clients">Клієнти</ListBackLink>
      )}
      <SectionTitle>Новий клієнт</SectionTitle>
      {draft ? <DraftRequest draft={draft} /> : null}
      <ClientForm
        mode="create"
        options={options}
        defaults={{
          ...EMPTY_CLIENT_DEFAULTS,
          // Новий клієнт отримує статус «Активний», хоч би де він стояв у списку (D247).
          statusId: options.activeStatusId ?? options.statuses[0]?.id ?? "",
          managerId: defaultManagerId,
          ...(draft
            ? {
                name: draft.name,
                phone: draft.phone,
                contactName: draft.contactName,
                sourceId: draft.sourceId,
              }
            : {}),
        }}
        draft={
          draft
            ? {
                id: draft.orderId,
                address: draft.address ? draft.deliveryText : null,
              }
            : undefined
        }
        action={actions.create}
        previewCode={actions.previewCode}
        findSimilar={actions.findSimilar}
        submitLabel={draft ? "Створити клієнта для чернетки" : "Створити клієнта"}
      />
    </div>
  );
}

/** Заявка перед очима: те, чого немає серед полів форми, не треба запам'ятовувати. */
function DraftRequest({ draft }: { draft: DraftClientData }) {
  return (
    <section className="flex flex-col gap-2" aria-label="Дані заявки">
      <Text variant="label">
        {draft.number ? `Заявка з чернетки № ${draft.number}` : "Заявка з чернетки"}
      </Text>
      {draft.sourceText ? (
        <blockquote className="rounded-field bg-grey-light px-4 py-3 text-body break-words whitespace-pre-line text-navy">
          {draft.sourceText}
        </blockquote>
      ) : null}
      <Text variant="muted">Доставка: {draft.deliveryText}</Text>
      <Text variant="muted">
        Заповнено лише те, що є в заявці: перевірте. Область і тип клієнта оберіть самі. Якщо такий
        клієнт уже є, поверніться до чернетки й виберіть його.
      </Text>
    </section>
  );
}
