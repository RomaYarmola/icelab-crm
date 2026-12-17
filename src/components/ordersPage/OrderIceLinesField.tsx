"use client";

import MainButton from "../shared/buttons/MainButton";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import CustomizedSelect from "../shared/customizedSelect/CustomizedSelect";
import type { IceLineDraft } from "./orderFormTypes";

interface OrderIceLinesFieldProps {
  lines: IceLineDraft[];
  onChange: (lines: IceLineDraft[]) => void;
  iceTypes: { id: string; name: string }[];
  /** Вид першого рядка: його в інших рядках не пропонуємо. */
  mainIceTypeId: string;
  /** Що показати в «виготовити» кожного рядка (підказка чи записане). */
  produceShown: string[];
  /** Ціна за прайсом чи записана: підказка в порожньому полі ціни. */
  pricePlaceholder: (iceTypeId: string) => string;
  /** Поле ціни лише тим, хто бачить гроші (D44). */
  showPrices: boolean;
  /** Після підтвердження ціну міняє власник окремо (D52). */
  priceLocked: boolean;
  /** Клієнту можна дробові кг (D354): на телефоні клавіатура з комою. */
  fractionalKg?: boolean;
}

/** Скільки видів можна додати понад перший (стільки ж приймає сервер). */
const MAX_EXTRA = 5;

/**
 * Інші види льоду в замовленні (D269), крім першого: вид, кілограми, «виготовити» й ціна. Рядки
 * йдуть у приховане поле `extraIceJson`.
 */
export default function OrderIceLinesField({
  lines,
  onChange,
  iceTypes,
  mainIceTypeId,
  produceShown,
  pricePlaceholder,
  showPrices,
  priceLocked,
  fractionalKg = false,
}: OrderIceLinesFieldProps) {
  const kgInputMode = fractionalKg ? "decimal" : "numeric";
  const update = (key: number, patch: Partial<IceLineDraft>) =>
    onChange(lines.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  const nextKey = () => lines.reduce((max, line) => Math.max(max, line.key), 0) + 1;

  // Порожні рядки (без виду й кг) не надсилаємо: сервер на них відповів би помилкою.
  const payload = lines
    .filter((line) => line.iceTypeId || line.kgSold.trim() !== "")
    .map((line) => ({
      iceTypeId: line.iceTypeId,
      kgSold: line.kgSold.trim() || "0",
      ...(line.produceTouched && line.kgToProduce.trim() !== ""
        ? { kgToProduce: line.kgToProduce.trim() }
        : {}),
      ...(showPrices && !priceLocked && line.price.trim() !== ""
        ? { price: line.price.trim() }
        : {}),
    }));

  return (
    <div className="flex flex-col gap-4">
      <input type="hidden" name="extraIceJson" value={JSON.stringify(payload)} />
      {lines.map((line, index) => {
        const taken = new Set(
          [
            mainIceTypeId,
            ...lines.filter((l) => l.key !== line.key).map((l) => l.iceTypeId),
          ].filter(Boolean),
        );
        return (
          <div
            key={line.key}
            className="flex flex-col gap-3 rounded-field border border-grey-field p-3"
          >
            <CustomizedSelect
              name=""
              label={`Тип льоду ${index + 2}`}
              options={[
                { value: "", label: "Оберіть вид льоду" },
                ...iceTypes
                  .filter((type) => !taken.has(type.id))
                  .map((type) => ({ value: type.id, label: type.name })),
              ]}
              value={line.iceTypeId}
              onChange={(event) => update(line.key, { iceTypeId: event.target.value })}
            />
            <CustomizedInput
              name=""
              label={`Продано ${index + 2}`}
              unit="кг"
              inputMode={kgInputMode}
              autoComplete="off"
              value={line.kgSold}
              onChange={(event) => update(line.key, { kgSold: event.target.value })}
            />
            <CustomizedInput
              name=""
              label={`Виготовити ${index + 2}`}
              unit="кг"
              inputMode={kgInputMode}
              autoComplete="off"
              value={produceShown[index] ?? ""}
              onChange={(event) =>
                update(line.key, { kgToProduce: event.target.value, produceTouched: true })
              }
            />
            {showPrices ? (
              <CustomizedInput
                name=""
                label={`Ціна ${index + 2}, ₴/кг`}
                inputMode="decimal"
                autoComplete="off"
                value={line.price}
                placeholder={pricePlaceholder(line.iceTypeId)}
                disabled={priceLocked}
                onChange={(event) => update(line.key, { price: event.target.value })}
                hint={priceLocked ? undefined : "Порожнє поле: ціна за прайсом."}
              />
            ) : null}
            <MainButton
              variant="outline"
              size="sm"
              fullWidth={false}
              onClick={() => onChange(lines.filter((item) => item.key !== line.key))}
            >
              Прибрати цей лід
            </MainButton>
          </div>
        );
      })}
      {lines.length < MAX_EXTRA ? (
        <MainButton
          variant="outline"
          fullWidth={false}
          onClick={() =>
            onChange([
              ...lines,
              {
                key: nextKey(),
                iceTypeId: "",
                kgSold: "",
                kgToProduce: "",
                produceTouched: false,
                price: "",
              },
            ])
          }
        >
          Додати ще вид льоду
        </MainButton>
      ) : null}
    </div>
  );
}
