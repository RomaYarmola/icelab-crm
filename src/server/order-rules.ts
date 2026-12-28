import type { OrderStatus } from "@/constants/constants";
import type { UserRole } from "./permissions";

/**
 * Правила замовлень (D51, D53, D56, D58): переходи статусів, хто що може змінювати, надбавка,
 * закриття, дублі. Чисті функції без бази й Next: їх легко перевірити таблицею (шість ролей на
 * вісім статусів). Права за матрицею B2 і локацію записів перевіряє сервер окремо, тут лише
 * бізнес-правила роздільно від доступу до даних (D14).
 */

/** Хто виконує перехід: роль користувача або система (автозакриття). */
export type Performer = UserRole | "system";

/**
 * Основний ланцюжок статусів. Скасування стоїть поза ним. «У виробництві» (`in_production`) з
 * 22.12.2026 у ланцюжку немає (D384): цех одразу ставить «Запаковано». Статус лишився в базі заради
 * історії, а замовлення, що вже в ньому, поводяться як підтверджені.
 */
export const STATUS_FLOW = [
  "draft",
  "confirmed",
  "packed",
  "shipped",
  "paid",
  "closed",
] as const satisfies readonly OrderStatus[];

export type FlowStatus = (typeof STATUS_FLOW)[number];

export type TransitionKind = "forward" | "back" | "cancel" | "restore";

/** Що ще, крім статусу, впливає на перехід. */
export type TransitionContext = {
  /** Замовлення встигли відправити до скасування (`shipped_at` заповнено). */
  wasShipped?: boolean;
};

/** Місце статусу в ланцюжку: старе «У виробництві» стоїть там, де «Підтверджено» (D384). */
const flowPosition = (status: OrderStatus): OrderStatus =>
  status === "in_production" ? "confirmed" : status;

const isFlowStatus = (status: OrderStatus): status is FlowStatus =>
  (STATUS_FLOW as readonly string[]).includes(status);

/** Наступний статус у ланцюжку (`null` для останнього, скасованого й невідомого). */
export function nextStatus(status: OrderStatus): FlowStatus | null {
  const position = flowPosition(status);
  if (!isFlowStatus(position)) return null;
  return STATUS_FLOW[STATUS_FLOW.indexOf(position) + 1] ?? null;
}

/** Попередній статус у ланцюжку (`null` для чернетки, скасованого й невідомого). */
export function previousStatus(status: OrderStatus): FlowStatus | null {
  // Старе «У виробництві» спершу повертають у «Підтверджено», а не одразу в чернетку.
  if (status === "in_production") return "confirmed";
  if (!isFlowStatus(status)) return null;
  return STATUS_FLOW[STATUS_FLOW.indexOf(status) - 1] ?? null;
}

/**
 * Хто виконує крок вперед до статусу (D51). «Оплачено» до B13 і готівки (B6) ставить власник
 * вручну; «Закрито» лише система, коли замовлення оплачене й боргів по боксах немає.
 */
const FORWARD_PERFORMERS: Record<Exclude<FlowStatus, "draft">, readonly Performer[]> = {
  confirmed: ["owner", "manager"],
  packed: ["owner", "location_lead", "production"],
  shipped: ["owner", "manager", "location_lead"],
  paid: ["owner"],
  closed: ["system"],
};

/** Скасувати до «Відправлено» можуть власник і менеджер, пізніше лише власник. */
const CANCEL_BEFORE_SHIPPED: readonly Performer[] = ["owner", "manager"];
const CANCEL_AFTER_SHIPPED: readonly Performer[] = ["owner"];
const CANCELLABLE_BEFORE_SHIPPED: readonly OrderStatus[] = [
  "draft",
  "confirmed",
  "in_production",
  "packed",
];
const CANCELLABLE_AFTER_SHIPPED: readonly OrderStatus[] = ["shipped", "paid"];

/** Крок назад лише власник (з приміткою). */
const BACK_PERFORMERS: readonly Performer[] = ["owner"];
/**
 * «Повернути в роботу» (з «Запаковано» в «Підтверджено», ТЗ 5.1 і 6.4, D73, D384): ще й старший локації.
 * Виробництву цієї кнопки немає.
 */
const BACK_FROM_PACKED_PERFORMERS: readonly Performer[] = ["owner", "location_lead"];

/**
 * «Повернути замовлення» (D410): скасоване знову стає чернеткою. Хто міг скасувати, той і повертає:
 * власник і менеджер, а відправлене до скасування лише власник.
 */
const restorePerformers = ({ wasShipped }: TransitionContext): readonly Performer[] =>
  wasShipped ? CANCEL_AFTER_SHIPPED : CANCEL_BEFORE_SHIPPED;

export type Transition = { from: OrderStatus; to: OrderStatus; kind: TransitionKind };

export type TransitionCheck =
  | { ok: true; kind: TransitionKind; needsNote: boolean }
  /** `forbidden`: роль не може; `invalid`: такого переходу немає (пропуск статусу, той самий статус). */
  | { ok: false; reason: string; code: "forbidden" | "invalid" };

/** Чи потрібна примітка: причина скасування, причина кроку назад, ручне «Оплачено» (D51). */
function needsNote(kind: TransitionKind, to: OrderStatus): boolean {
  return kind === "cancel" || kind === "back" || to === "paid";
}

const NOT_ALLOWED = "Цей перехід недоступний.";
const NOT_FOR_ROLE = "Ця роль не може виконати цей перехід.";

/**
 * Чи можна перевести замовлення зі статусу `from` у `to`. Кроки вперед лише на один статус, без
 * пропусків; скасування з будь-якого незавершеного; назад лише власник (з «Запаковано» ще й старший
 * локації, D73); зі скасованого лише в чернетку (D410). Повертає, чи потрібна примітка.
 */
export function checkTransition(
  from: OrderStatus,
  to: OrderStatus,
  performer: Performer,
  context: TransitionContext = {},
): TransitionCheck {
  if (from === to) return { ok: false, reason: NOT_ALLOWED, code: "invalid" };

  if (from === "cancelled" && to === "draft") {
    return restorePerformers(context).includes(performer)
      ? { ok: true, kind: "restore", needsNote: false }
      : {
          ok: false,
          reason: context.wasShipped
            ? "Замовлення було відправлене до скасування: повернути його може лише власник."
            : "Повернути скасоване замовлення може лише власник або менеджер.",
          code: "forbidden",
        };
  }

  if (to === "cancelled") {
    if (CANCELLABLE_BEFORE_SHIPPED.includes(from)) {
      return CANCEL_BEFORE_SHIPPED.includes(performer)
        ? { ok: true, kind: "cancel", needsNote: true }
        : { ok: false, reason: NOT_FOR_ROLE, code: "forbidden" };
    }
    if (CANCELLABLE_AFTER_SHIPPED.includes(from)) {
      return CANCEL_AFTER_SHIPPED.includes(performer)
        ? { ok: true, kind: "cancel", needsNote: true }
        : {
            ok: false,
            reason: "Після відправлення скасувати замовлення може лише власник.",
            code: "forbidden",
          };
    }
    return { ok: false, reason: NOT_ALLOWED, code: "invalid" };
  }

  if (!isFlowStatus(flowPosition(from)) || !isFlowStatus(to))
    return { ok: false, reason: NOT_ALLOWED, code: "invalid" };

  if (nextStatus(from) === to) {
    const allowed = FORWARD_PERFORMERS[to as Exclude<FlowStatus, "draft">];
    return allowed.includes(performer)
      ? { ok: true, kind: "forward", needsNote: needsNote("forward", to) }
      : { ok: false, reason: NOT_FOR_ROLE, code: "forbidden" };
  }

  if (previousStatus(from) === to && from !== "draft") {
    const fromPacked = from === "packed";
    const allowed = fromPacked ? BACK_FROM_PACKED_PERFORMERS : BACK_PERFORMERS;
    return allowed.includes(performer)
      ? { ok: true, kind: "back", needsNote: true }
      : {
          ok: false,
          reason: fromPacked
            ? "Повернути замовлення в роботу може лише власник або старший локації."
            : "Повернути замовлення на крок назад може лише власник.",
          code: "forbidden",
        };
  }

  return { ok: false, reason: NOT_ALLOWED, code: "invalid" };
}

/**
 * Групова зміна статусу (D299): лише крок вперед, що не потребує примітки, тобто «Підтверджено»,
 * «Запаковано», «Відправлено». Скасування, крок назад і ручне «Оплачено» вимагають
 * причини, тож їх роблять на картці.
 */
export const BULK_TARGETS = [
  "confirmed",
  "packed",
  "shipped",
] as const satisfies readonly FlowStatus[];

export type BulkTarget = (typeof BULK_TARGETS)[number];

/** Куди виконавець може перевести замовлення групою: наступний статус, якщо крок дозволено. */
export function bulkTarget(from: OrderStatus, performer: Performer): BulkTarget | null {
  const next = nextStatus(from);
  if (!next || !(BULK_TARGETS as readonly string[]).includes(next)) return null;
  const check = checkTransition(from, next, performer);
  return check.ok && check.kind === "forward" && !check.needsNote ? (next as BulkTarget) : null;
}

/** Для списку: з якого статусу куди роль може перевести замовлення групою (решти статусів немає). */
export function bulkTargetsFor(performer: Performer): Partial<Record<OrderStatus, BulkTarget>> {
  const targets: Partial<Record<OrderStatus, BulkTarget>> = {};
  for (const status of [...STATUS_FLOW, "in_production"] as const) {
    const target = bulkTarget(status, performer);
    if (target) targets[status] = target;
  }
  return targets;
}

/** Чи має роль хоч один груповий крок: від цього залежить, чи показувати «Вибрати» у списку. */
export function canBulkChange(performer: Performer): boolean {
  return Object.keys(bulkTargetsFor(performer)).length > 0;
}

/** Усі переходи, доступні виконавцю зі статусу (для кнопок на картці). */
export function allowedTransitions(
  from: OrderStatus,
  performer: Performer,
  context: TransitionContext = {},
): Transition[] {
  const targets: OrderStatus[] = [];
  const next = nextStatus(from);
  const previous = previousStatus(from);
  if (next) targets.push(next);
  if (previous) targets.push(previous);
  targets.push(from === "cancelled" ? "draft" : "cancelled");

  return targets.flatMap((to) => {
    const check = checkTransition(from, to, performer, context);
    return check.ok ? [{ from, to, kind: check.kind }] : [];
  });
}

/** Перехід для кнопки на картці: куди, який це крок і чи потрібна примітка (причина). */
export type TransitionOption = { to: OrderStatus; kind: TransitionKind; needsNote: boolean };

/**
 * Кнопки переходів, доступні виконавцю зі статусу (D51): куди можна перейти, чи це крок вперед,
 * назад, скасування чи повернення скасованого і чи треба писати причину. Права на локацію сервер перевіряє окремо.
 */
export function transitionOptions(
  from: OrderStatus,
  performer: Performer,
  context: TransitionContext = {},
): TransitionOption[] {
  return allowedTransitions(from, performer, context).flatMap((transition) => {
    const check = checkTransition(transition.from, transition.to, performer, context);
    return check.ok ? [{ to: transition.to, kind: check.kind, needsNote: check.needsNote }] : [];
  });
}

/**
 * Які мітки часу ставить перехід у статус (`orders.confirmed_at` тощо). Назад ці мітки знімаємо
 * зі статусу, який залишили. `seen_by_production_at` веде екран виробництва (B6).
 */
export const STATUS_TIMESTAMP_COLUMN = {
  confirmed: "confirmedAt",
  packed: "packedAt",
  shipped: "shippedAt",
  paid: "paidAt",
  closed: "closedAt",
} as const;

// ---------------------------------------------------------------------------------------------
// Що можна змінювати (D58)
// ---------------------------------------------------------------------------------------------

export type CoreEdit = "free" | "owner_note" | "none";

export type EditPolicy = {
  /**
   * Основні поля (клієнт, дата, тип льоду, кг, доставка, адреса, тара, оплата, позиції):
   * `free` для власника та менеджера, доки замовлення не запаковане (D384), `owner_note` у
   * запакованому (лише власник із приміткою), `none` далі.
   */
  core: CoreEdit;
  /** Ціна: `free` у чернетці (власник, менеджер), `override` після підтвердження лише власник із приміткою. */
  price: "free" | "override" | "none";
  /** «Виготовити»: власник і менеджер, старший локації (своєї локації) після підтвердження. */
  produce: boolean;
  /** Коментар для виробництва. */
  comment: boolean;
  /** Внутрішній коментар: лише власник і менеджер. */
  internalComment: boolean;
};

const NONE: EditPolicy = {
  core: "none",
  price: "none",
  produce: false,
  comment: false,
  internalComment: false,
};

/** Що може змінювати роль у замовленні зі статусом (D58). Локацію запису сервер перевіряє окремо. */
export function editPolicy(status: OrderStatus, role: UserRole): EditPolicy {
  if (status === "cancelled" || status === "closed") return NONE;

  const isOffice = role === "owner" || role === "manager";

  if (role === "location_lead") {
    // Старший локації змінює лише «виготовити» і коментар для виробництва (D58).
    return {
      ...NONE,
      produce: status !== "draft" && status !== "shipped" && status !== "paid",
      comment: status !== "draft",
    };
  }
  if (!isOffice) return NONE;

  const afterShipping = status === "shipped" || status === "paid";
  const core: CoreEdit =
    status === "draft" || status === "confirmed" || status === "in_production"
      ? "free"
      : status === "packed"
        ? role === "owner"
          ? "owner_note"
          : "none"
        : "none";
  const price: EditPolicy["price"] =
    status === "draft" ? "free" : role === "owner" ? "override" : "none";

  return {
    core,
    price,
    produce: !afterShipping,
    comment: true,
    internalComment: true,
  };
}

/** Видалити (м'яко) можна лише чернетку, власник і менеджер (D58). */
export function canDeleteDraft(status: OrderStatus, role: UserRole): boolean {
  return status === "draft" && (role === "owner" || role === "manager");
}

// ---------------------------------------------------------------------------------------------
// Надбавка (D53)
// ---------------------------------------------------------------------------------------------

/**
 * Надбавка в відсотках для підказки «виготовити»: лише окрема надбавка з картки клієнта, інакше 0
 * (Роман, 20.11.2026: надбавка потрібна не кожному клієнту, тож менеджер задає її вручну в картці;
 * автоматично за Новою Поштою чи застосуванням не додаємо). Лише підказка: менеджер чи старший
 * локації можуть змінити число (відповідь Романа Б2.2).
 */
export function suggestMarkupPercent(input: { clientOverridePercent: number | null }): number {
  const percent = input.clientOverridePercent;
  return percent !== null && Number.isFinite(percent) ? percent : 0;
}

// ---------------------------------------------------------------------------------------------
// Закриття і дублі (D51, D56)
// ---------------------------------------------------------------------------------------------

/**
 * Замовлення закривається, коли воно оплачене й за ним немає боргу по боксах (D51). Боргів по
 * боксах до блока B9 немає, тож `boxDebts` типово 0 і закриття залежить лише від оплати.
 */
export function isReadyToClose(order: { status: OrderStatus }, boxDebts = 0): boolean {
  return order.status === "paid" && boxDebts === 0;
}

type DuplicateKey = {
  id?: string;
  clientId: string;
  orderDate: string;
  iceTypeId: string | null;
  status: OrderStatus;
  deleted?: boolean;
};

/**
 * Чи схоже замовлення `other` на `order` (D56): той самий клієнт, та сама дата виконання й той самий
 * тип льоду, і воно не скасоване та не видалене. Саме з собою замовлення не збігається.
 */
export function isLikelyDuplicate(order: DuplicateKey, other: DuplicateKey): boolean {
  if (order.id !== undefined && order.id === other.id) return false;
  if (other.status === "cancelled" || other.deleted) return false;
  return (
    order.clientId === other.clientId &&
    order.orderDate === other.orderDate &&
    order.iceTypeId === other.iceTypeId
  );
}
