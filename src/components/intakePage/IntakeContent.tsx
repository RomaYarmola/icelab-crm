import { ROLE_LABELS } from "@/server/permissions";
import { getInitial } from "@/utils/initials";
import type { IntakeStatus } from "@/server/telegram/admin";
import { isCaptureActive } from "@/server/telegram/settings";
import { formatDateTime } from "@/utils/formatDate";
import Card from "../shared/cards/Card";
import Tag from "../shared/chips/Tag";
import Notification from "../shared/notification/Notification";
import Text from "../shared/texts/Text";
import PageActions from "../shared/header/PageActions";
import PageMenu from "../shared/header/PageMenu";
import SettingsIcon from "../shared/icons/SettingsIcon";
import SubTitle from "../shared/titles/SubTitle";
import ChatIcon from "../shared/icons/ChatIcon";
import OrdersIcon from "../shared/icons/OrdersIcon";
import TickIcon from "../shared/icons/TickIcon";
import StepStrip from "../shared/steps/StepStrip";
import ActionForm from "./ActionForm";
import TelegramCodeButton from "./TelegramCodeButton";
import RowItem from "../shared/rowList/RowItem";
import RowList from "../shared/rowList/RowList";
import MoreIcon from "../shared/icons/MoreIcon";
import ModalButton from "../shared/modal/ModalButton";
import type { IntakeActions } from "./intakeTypes";

interface IntakeContentProps {
  status: IntakeStatus;
  actions: IntakeActions;
}

/**
 * Екран «Прийом заявок» (B11, ТЗ 6.12): чи налаштований бот, підключення до цієї адреси, група й топіки
 * Київ і Львів, прив'язка менеджерів до Telegram. Токен і секрет не показуються, лише «є» чи «немає».
 */
export default function IntakeContent({ status, actions }: IntakeContentProps) {
  const { settings } = status;
  const capturing = isCaptureActive(settings.capture);
  const topics = [
    { target: "kyiv", label: "Київ", id: settings.topicKyiv },
    { target: "lviv", label: "Львів", id: settings.topicLviv },
  ] as const;

  // «Бот» і «Група й топіки» у вікні «Налаштування бота» з шапки (D351), як у прототипі: на екрані
  // лише кроки й підключення користувачів. На телефоні той самий пункт у «⋯».
  const botSettings = (
    <div className="flex flex-col gap-6">
      <section aria-label="Бот" className="flex flex-col gap-3">
        <SubTitle>Бот</SubTitle>
        {status.hasToken && status.hasWebhookSecret ? (
          <Notification variant="success">Токен бота й секрет webhook налаштовано.</Notification>
        ) : (
          <Notification variant="warning" title="Бот не налаштований">
            Додайте у змінні середовища сервера токен бота (TELEGRAM_BOT_TOKEN) і секрет webhook
            (TELEGRAM_WEBHOOK_SECRET) та перезапустіть застосунок. На екрані вони не показуються.
          </Notification>
        )}
        <Text variant="muted">
          Бот читає групу «Замовлення» та складає з повідомлень чернетки замовлень. Щоб Telegram
          почав надсилати події, підключіть бота до цієї адреси застосунку.
        </Text>
        <ActionForm
          action={actions.check}
          label="Перевірити з’єднання"
          loadingText="Перевіряємо…"
          disabled={!status.hasToken}
        />
        <ActionForm
          action={actions.connect}
          label="Підключити бота до цієї адреси"
          loadingText="Підключаємо…"
          disabled={!status.hasToken || !status.hasWebhookSecret}
        />
      </section>

      <section aria-label="Група й топіки" className="flex flex-col gap-3">
        <SubTitle>Група й топіки</SubTitle>
        <Text variant="muted">
          Бот приймає заявки лише з топіків «Київ» і «Львів» своєї групи. Щоб їх визначити,
          натисніть кнопку нижче й напишіть будь-яке повідомлення в потрібному топіку (з вашого
          підключеного Telegram).
        </Text>
        {capturing ? (
          <Notification variant="info">
            Чекаємо повідомлення в топіку «{settings.capture!.target === "kyiv" ? "Київ" : "Львів"}»
            до {formatDateTime(new Date(settings.capture!.expiresAt))}.
            <div className="mt-3 max-w-xs">
              <ActionForm
                action={actions.cancelCapture}
                label="Скасувати"
                loadingText="Скасовуємо…"
              />
            </div>
          </Notification>
        ) : null}
        <ul className="grid gap-3 sm:grid-cols-2">
          {topics.map((topic) => (
            <Card as="li" key={topic.target} className="flex flex-col gap-3 p-4">
              <div className="flex items-start justify-between gap-3">
                <SubTitle>Топік «{topic.label}»</SubTitle>
                <Tag className="shrink-0">{topic.id !== null ? "Визначено" : "Не визначено"}</Tag>
              </div>
              <ActionForm
                action={actions.startCapture}
                fields={{ target: topic.target }}
                label={topic.id !== null ? "Визначити заново" : "Визначити топік"}
                loadingText="Зачекайте…"
                disabled={!status.hasToken}
              />
            </Card>
          ))}
        </ul>
        <Text variant="muted">
          {settings.groupChatId !== null ? "Група запам’ятована." : "Групу ще не визначено."}
        </Text>
      </section>
    </div>
  );
  const isBotReady = status.hasToken && status.hasWebhookSecret;
  const settingsButton = (isMenu: boolean) => (
    <ModalButton
      label="Налаштування бота"
      title="Налаштування бота"
      subtitle="Підключення бота, група й топіки Київ і Львів"
      buttonVariant="outline"
      icon={<SettingsIcon className="size-5" />}
      fullWidth={isMenu}
      className={isMenu ? undefined : "hidden md:inline-flex"}
    >
      {botSettings}
    </ModalButton>
  );

  return (
    <div className="flex flex-col gap-6">
      <StepStrip
        label="Як заявка стає замовленням"
        steps={[
          { icon: <ChatIcon />, title: "Клієнт пише боту або в групу" },
          { icon: <OrdersIcon />, title: "CRM робить чернетку замовлення" },
          {
            icon: <TickIcon />,
            title: "Менеджер підтверджує в «Чернетках»",
            state: "current",
          },
        ]}
      />
      {/* Підключення користувачів першим, з перемикачем вигляду в рядку заголовка, як у прототипі
          (D339). Рідкісні дії сховані в «⋯». Бот і група у вікні «Налаштування бота» (D351). */}
      <section aria-labelledby="intake-users" className="flex flex-col gap-3">
        <RowList
          label="Підключення користувачів"
          storageKey="intake"
          toolbar={
            <div className="flex flex-wrap items-baseline gap-x-2">
              <SubTitle id="intake-users">Підключення користувачів</SubTitle>
              <Text as="span" variant="muted" className="text-small">
                щоб отримувати й підтверджувати заявки в Telegram
              </Text>
            </div>
          }
        >
          {status.users.map((user) => {
            const canConfirm = user.role === "owner" || user.role === "manager";
            const hasMore = canConfirm || user.isLinked;
            return (
              <RowItem
                key={user.id}
                avatar={getInitial(user.fullName)}
                title={user.fullName}
                lines={[
                  `${ROLE_LABELS[user.role]}${user.locationName ? ` · ${user.locationName}` : ""}`,
                ]}
                side={
                  <>
                    <Tag variant={user.isLinked ? "green" : "neutral"}>
                      {user.isLinked ? "Підключено" : "Не підключено"}
                    </Tag>
                    {user.isConfirmer ? <Tag variant="blue">Підтверджує заявки</Tag> : null}
                    <TelegramCodeButton
                      action={actions.createCode}
                      profileId={user.id}
                      userName={user.fullName}
                      isLinked={user.isLinked}
                      disabled={!status.hasToken}
                    />
                    {hasMore ? (
                      <ModalButton
                        label={`Ще дії: ${user.fullName}`}
                        title={user.fullName}
                        subtitle={ROLE_LABELS[user.role]}
                        trigger="icon"
                        icon={<MoreIcon className="size-5" />}
                      >
                        <div className="flex flex-col gap-3">
                          {canConfirm ? (
                            <ActionForm
                              action={actions.setConfirmer}
                              fields={{
                                profileId: user.id,
                                allowed: user.isConfirmer ? "no" : "yes",
                              }}
                              label={
                                user.isConfirmer
                                  ? "Забрати право підтверджувати"
                                  : "Може підтверджувати заявки"
                              }
                              loadingText="Зачекайте…"
                            />
                          ) : null}
                          {user.isLinked ? (
                            <ActionForm
                              action={actions.unlink}
                              fields={{ profileId: user.id }}
                              label="Відключити Telegram"
                              loadingText="Відключаємо…"
                            />
                          ) : null}
                        </div>
                      </ModalButton>
                    ) : null}
                  </>
                }
              />
            );
          })}
        </RowList>
        <Text variant="muted" className="max-w-2xl">
          Створіть код, користувач надсилає його боту в Telegram: /start КОД. Заявки приймаємо лише
          від підключених менеджерів і власника; водіям підключення потрібне для своїх доставок,
          бухгалтерам для нагадувань про платежі, старшим локації й виробництву для нагадувань про
          посилки з боксами.{" "}
          {status.anyoneConfirms
            ? "Підтверджувати заявки зараз може кожен менеджер і власник; щоб обмежити, позначте потрібних людей у «⋯»."
            : "Підтверджувати заявки можуть лише позначені люди. Відхиляти й виправляти чернетки можуть усі."}
        </Text>
      </section>

      {isBotReady ? null : (
        <Notification variant="warning" title="Бот не налаштований">
          Заявки з Telegram не приходять. Відкрийте «Налаштування бота» в шапці.
        </Notification>
      )}
      <PageActions>{settingsButton(false)}</PageActions>
      <PageMenu>{settingsButton(true)}</PageMenu>
    </div>
  );
}
