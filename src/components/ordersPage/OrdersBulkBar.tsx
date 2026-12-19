import type { ReactNode } from "react";
import MainButton from "../shared/buttons/MainButton";
import Text from "../shared/texts/Text";
import { getCardClassName } from "@/components/shared/cards/cardStyles";

interface OrdersBulkBarProps {
  selectedCount: number;
  /** Результат останньої дії: повідомлення про успіх чи помилки по замовленнях. */
  notice: ReactNode;
  /** Кнопки дій: по одній на кожен крок, що є серед обраних замовлень. */
  actions: { to: string; label: string; count: number }[];
  runningTo: string | null;
  onAction: (to: string) => void;
  onSelectAll: () => void;
  onClear: () => void;
  /** «Скасувати вибір» унизу панелі: вийти з режиму вибору, не гортаючи до кнопки вгорі (D370). */
  onCancel: () => void;
}

/**
 * Панель дій над обраними замовленнями (D299). Прилипає до низу екрана: на телефоні над нижньою
 * панеллю меню, на комп'ютері біля краю вікна. Повідомлення про результат у ній же, щоб його було
 * видно, де б не стояв список.
 */
export default function OrdersBulkBar({
  selectedCount,
  notice,
  actions,
  runningTo,
  onAction,
  onSelectAll,
  onClear,
  onCancel,
}: OrdersBulkBarProps) {
  const busy = runningTo !== null;
  return (
    <div
      className={getCardClassName({
        className:
          "sticky bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-20 flex max-h-[60dvh] flex-col gap-3 overflow-y-auto lg:bottom-4",
      })}
    >
      {notice}
      <div className="flex items-center justify-between gap-2">
        <Text className="font-semibold">Обрано: {selectedCount}</Text>
        <div className="flex gap-1">
          <MainButton
            variant="ghost"
            size="sm"
            fullWidth={false}
            onClick={onSelectAll}
            disabled={busy}
          >
            Обрати всі
          </MainButton>
          <MainButton
            variant="ghost"
            size="sm"
            fullWidth={false}
            onClick={onClear}
            disabled={busy || selectedCount === 0}
          >
            Зняти
          </MainButton>
        </div>
      </div>
      {actions.length > 0 ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {actions.map((action) => (
            <MainButton
              key={action.to}
              fullWidth={false}
              className="w-full sm:w-auto"
              onClick={() => onAction(action.to)}
              isLoading={runningTo === action.to}
              disabled={busy}
            >
              {action.label} ({action.count})
            </MainButton>
          ))}
        </div>
      ) : (
        <Text variant="muted">
          Оберіть замовлення, щоб одним натисканням перевести їх на наступний крок.
        </Text>
      )}
      <MainButton
        variant="outline"
        fullWidth={false}
        className="w-full sm:w-auto sm:self-start"
        onClick={onCancel}
        disabled={busy}
      >
        Скасувати вибір
      </MainButton>
    </div>
  );
}
