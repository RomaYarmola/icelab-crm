"use client";

import { useActionState } from "react";
import type { Directory, DirectoryItem, DirectoryKind } from "@/server/directories";
import { INITIAL_FORM_STATE } from "@/utils/formState";
import type { FormAction } from "../clientsPage/clientActions";
import IconButton from "../shared/buttons/IconButton";
import MainButton from "../shared/buttons/MainButton";
import Tag from "../shared/chips/Tag";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import CustomizedSelect from "../shared/customizedSelect/CustomizedSelect";
import ChevronIcon from "../shared/icons/ChevronIcon";
import PencilIcon from "../shared/icons/PencilIcon";
import PlusIcon from "../shared/icons/PlusIcon";
import ModalButton from "../shared/modal/ModalButton";
import Form from "../shared/form/Form";
import FormMessage from "../shared/form/FormMessage";
import RowItem from "../shared/rowList/RowItem";
import RowList from "../shared/rowList/RowList";
import TabLinks from "../shared/tabs/TabLinks";
import Notification from "../shared/notification/Notification";
import Text from "../shared/texts/Text";
import SectionTitle from "../shared/titles/SectionTitle";

interface DirectoriesContentProps {
  directories: Directory[];
  activeKind: DirectoryKind;
  actions: { add: FormAction; update: FormAction };
  /** Початок адреси вкладки, до якого дописується довідник (функцію в клієнтський компонент не передати). */
  tabPrefix?: string;
}

/** Коротко, що станеться після змін у кожному довіднику. */
const HINTS: Record<DirectoryKind, string> = {
  ice_types:
    "Новий тип льоду з'явиться у формі замовлення, прайсі й боті. Ціни в нього ще немає: задайте її в «Прайсі», інакше замовлення не підтвердити.",
  box_types:
    "Нова тара з'явиться у формі замовлення. Вагу й розміри для накладних задають на екрані «Нова Пошта», ціну продажу в «Прайсі».",
  order_sources: "Звідки прийшло замовлення. «Сайт» і «Telegram» ставить система, їх не приховати.",
  client_statuses: "«Активний» отримує кожен новий клієнт, його не приховати.",
  client_applications: "Для чого клієнт бере лід: показується в картці й аналітиці.",
};

const BOX_KIND_LABELS = { ice: "бокс для льоду", dewar: "сосуд Дюара" } as const;

function boxDetails(item: DirectoryItem): string | null {
  if (!item.box) return null;
  return [
    BOX_KIND_LABELS[item.box.kind],
    item.box.capacityKg ? `${Number(item.box.capacityKg)} кг` : null,
    item.box.volumeL ? `${item.box.volumeL} л` : null,
  ]
    .filter(Boolean)
    .join(", ");
}

function ItemRow({
  kind,
  item,
  isFirst,
  isLast,
  action,
}: {
  kind: DirectoryKind;
  item: DirectoryItem;
  isFirst: boolean;
  isLast: boolean;
  action: FormAction;
}) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);
  const details = boxDetails(item);
  const hidden = (
    <>
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="id" value={item.id} />
    </>
  );
  // Стрілки ліворуч, «Перейменувати» з олівцем одразу після назви, «Приховати» праворуч (D337).
  return (
    <RowItem
      control={
        <form action={formAction} className="flex gap-1">
          {hidden}
          <IconButton
            type="submit"
            name="op"
            value="up"
            variant="outline"
            size="sm"
            disabled={isFirst || isPending}
            label={`Вище: ${item.name}`}
          >
            <ChevronIcon className="size-4 rotate-180" />
          </IconButton>
          <IconButton
            type="submit"
            name="op"
            value="down"
            variant="outline"
            size="sm"
            disabled={isLast || isPending}
            label={`Нижче: ${item.name}`}
          >
            <ChevronIcon className="size-4" />
          </IconButton>
        </form>
      }
      title={item.name}
      titleAside={
        <>
          {item.isService ? <Tag variant="blue">Потрібне системі</Tag> : null}
          <ModalButton
            label="Перейменувати"
            title={item.name}
            buttonVariant="outline"
            buttonSize="sm"
            icon={<PencilIcon className="size-4" />}
          >
            <RenameForm kind={kind} item={item} action={action} />
          </ModalButton>
        </>
      }
      isMuted={!item.isActive}
      lines={details ? [details] : undefined}
      side={
        <>
          {item.isActive ? null : <Tag>Приховано</Tag>}
          {item.isService ? null : (
            <form action={formAction}>
              {hidden}
              <MainButton
                type="submit"
                name="op"
                value={item.isActive ? "hide" : "show"}
                variant="outline"
                size="sm"
                fullWidth={false}
                disabled={isPending}
              >
                {item.isActive ? "Приховати" : "Показати"}
              </MainButton>
            </form>
          )}
        </>
      }
      below={<FormMessage state={state} />}
    />
  );
}

/** Нова назва значення у вікні (D320): власний стан форми, тож успіх закриває вікно. */
function RenameForm({
  kind,
  item,
  action,
}: {
  kind: DirectoryKind;
  item: DirectoryItem;
  action: FormAction;
}) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);
  return (
    <Form action={formAction}>
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="id" value={item.id} />
      <input type="hidden" name="op" value="rename" />
      <CustomizedInput
        name="name"
        label="Нова назва"
        autoComplete="off"
        defaultValue={item.name}
        required
      />
      <FormMessage state={state} />
      <MainButton type="submit" isLoading={isPending} loadingText="Зберігаємо…">
        Зберегти назву
      </MainButton>
    </Form>
  );
}

function AddForm({ kind, action }: { kind: DirectoryKind; action: FormAction }) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);
  // Після успіху очищаємо поля: ключ форми змінюється разом із повідомленням.
  const values = state.status === "success" ? {} : (state.values ?? {});
  return (
    <Form action={formAction} key={state.status === "success" ? state.message : "form"}>
      <input type="hidden" name="kind" value={kind} />
      <CustomizedInput
        name="name"
        label="Назва"
        autoComplete="off"
        defaultValue={values.name ?? ""}
        required
      />
      {kind === "box_types" ? (
        <>
          <CustomizedSelect
            name="boxKind"
            label="Вид тари"
            options={[
              { value: "ice", label: "Бокс для льоду" },
              { value: "dewar", label: "Сосуд Дюара (для азоту)" },
            ]}
            defaultValue={values.boxKind || "ice"}
          />
          <CustomizedInput
            name="capacityKg"
            label="Місткість, кг льоду"
            inputMode="decimal"
            autoComplete="off"
            defaultValue={values.capacityKg ?? ""}
            hint="Необов'язково. Потрібна для підказки «скільки боксів»."
          />
          <CustomizedInput
            name="volumeL"
            label="Об'єм, л"
            inputMode="numeric"
            autoComplete="off"
            defaultValue={values.volumeL ?? ""}
          />
        </>
      ) : null}
      <FormMessage state={state} />
      <MainButton type="submit" isLoading={isPending} loadingText="Додаємо…">
        Додати
      </MainButton>
    </Form>
  );
}

/**
 * Екран «Довідники» (B18, D247): вкладка на кожен довідник, значення в порядку списків вибору.
 * Видалення немає, лише «Приховати»: старі записи зберігають своє значення.
 */
export default function DirectoriesContent({
  directories,
  activeKind,
  actions,
  tabPrefix = "/directories?kind=",
}: DirectoriesContentProps) {
  const tabItems = directories.map((directory) => ({
    id: directory.kind,
    label: directory.label,
    href: `${tabPrefix}${directory.kind}`,
    count: directory.items.length,
  }));
  const active = directories.find((directory) => directory.kind === activeKind) ?? directories[0]!;
  return (
    <div className="flex flex-col gap-6">
      <Notification title="Приховане не зникає">
        Значення для списків вибору. Видалити не можна, лише приховати: старі замовлення й клієнти
        зберігають своє значення. Перейменування видно одразу всюди.
      </Notification>

      <TabLinks label="Довідники" activeId={active.kind} items={tabItems} className="lg:hidden" />

      <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[16rem_minmax(0,1fr)] lg:items-start">
        <TabLinks
          label="Довідники"
          activeId={active.kind}
          items={tabItems}
          variant="side"
          className="hidden lg:block"
        />
        <section aria-labelledby="directory-items" className="flex min-w-0 flex-col gap-4">
          <RowList
            label={active.label}
            storageKey="directories"
            isSwitchHidden
            heading={
              <>
                <div className="flex max-w-2xl flex-col gap-0.5">
                  <SectionTitle id="directory-items">{active.label}</SectionTitle>
                  <Text variant="muted">{HINTS[active.kind]}</Text>
                </div>
                <ModalButton
                  label="Додати значення"
                  title={`Нове значення: ${active.label}`}
                  buttonVariant="fill"
                  icon={<PlusIcon className="size-5" />}
                >
                  <AddForm key={active.kind} kind={active.kind} action={actions.add} />
                </ModalButton>
              </>
            }
          >
            {active.items.map((item, index) => (
              <ItemRow
                key={item.id}
                kind={active.kind}
                item={item}
                isFirst={index === 0}
                isLast={index === active.items.length - 1}
                action={actions.update}
              />
            ))}
          </RowList>
        </section>
      </div>
    </div>
  );
}
