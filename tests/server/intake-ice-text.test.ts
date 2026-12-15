import { describe, expect, it } from "vitest";
import { iceCodesInText, reconcileIceType } from "@/server/intake/ice-from-text";
import type { ParseResult } from "@/server/intake/schema";

const TYPES = [
  { code: "2mm", name: "2 мм" },
  { code: "3mm", name: "3 мм" },
  { code: "16mm", name: "16 мм" },
  { code: "19mm", name: "19 мм" },
  { code: "block", name: "Блок" },
];

const parsed = (overrides: Partial<ParseResult> = {}): ParseResult => ({
  client: { code: "АА1", name_guess: null, confidence: 0.9 },
  order_date: "2026-12-17",
  kg_sold: 200,
  ice_type: null,
  box: { type_code: null, count: null, ownership: null },
  delivery: {
    method: null,
    city: null,
    np_warehouse_number: null,
    address: null,
    time_window: "до 12:00",
    recipient_name: null,
    recipient_phone: null,
  },
  payment_hint: null,
  comment: null,
  unclear: [],
  ...overrides,
});

describe("тип льоду за текстом заявки (D304)", () => {
  it("«200кг 3мм»: модель поставила 2 мм і написала, що 3 мм немає в списку (15.12.2026)", () => {
    const result = reconcileIceType(
      "Горіх 17.12 четвер \n200кг 3мм  доставка до 12:00",
      parsed({
        ice_type: "2mm",
        unclear: [
          "Лід 3 мм у списку немає, є 2 мм, 16 мм, 19 мм і блок. Перевірте тип льоду.",
          "Спосіб доставки не вказано.",
        ],
      }),
      TYPES,
    );
    expect(result.ice_type).toBe("3mm");
    expect(result.unclear).toEqual(["Спосіб доставки не вказано."]);
    expect(result.kg_sold).toBe(200);
  });

  it("модель не вказала тип: беремо названий у тексті", () => {
    expect(reconcileIceType("Горіх 200кг 3мм завтра", parsed(), TYPES).ice_type).toBe("3mm");
    expect(reconcileIceType("Горіх 100кг блок у понеділок", parsed(), TYPES).ice_type).toBe(
      "block",
    );
  });

  it("різні написання: 3мм, 3 мм, 3-мм, 3ММ, 3mm латиницею, 3-ка", () => {
    for (const written of ["3мм", "3 мм", "3-мм", "3ММ", "3mm", "3мm", "3-ка", "3ки"]) {
      expect(iceCodesInText(`Горіх ${written} 40кг`, TYPES), written).toEqual(["3mm"]);
    }
    expect(iceCodesInText("Горіх 16-ка 40кг", TYPES)).toEqual(["16mm"]);
    expect(iceCodesInText("Горіх блоки 40кг", TYPES)).toEqual(["block"]);
  });

  it("число не є частиною більшого, а тип не плутається з іншим", () => {
    expect(iceCodesInText("Горіх 13мм 40кг", TYPES)).toEqual([]);
    expect(iceCodesInText("Горіх 1.3 мм 40кг", TYPES)).toEqual([]);
    expect(iceCodesInText("Горіх 23 мм 40кг", TYPES)).toEqual([]);
    expect(iceCodesInText("Горіх 3мм 40кг", TYPES)).not.toContain("2mm");
    expect(iceCodesInText("Горіх 40кг, блокнот", TYPES)).toEqual([]);
    expect(iceCodesInText("Горіх 3 кг завтра", TYPES)).toEqual([]);
  });

  it("правильна відповідь моделі лишається; хибне зауваження про цей тип прибирається", () => {
    const right = parsed({ ice_type: "3mm", unclear: ["Спосіб доставки не вказано."] });
    expect(reconcileIceType("Горіх 3мм 40кг", right, TYPES)).toBe(right);

    const complained = reconcileIceType(
      "Горіх 3мм 40кг",
      parsed({ ice_type: "3mm", unclear: ["Тип 3 мм у списку немає."] }),
      TYPES,
    );
    expect(complained.ice_type).toBe("3mm");
    expect(complained.unclear).toEqual([]);
  });

  it("зауваження, які не про названий тип, лишаються", () => {
    const result = reconcileIceType(
      "Горіх 3мм 40кг",
      parsed({
        ice_type: "2mm",
        unclear: ["Для льоду 3 мм немає ваги.", "Лід 9 мм у списку немає.", "Дата неясна."],
      }),
      TYPES,
    );
    expect(result.ice_type).toBe("3mm");
    expect(result.unclear).toEqual([
      "Для льоду 3 мм немає ваги.",
      "Лід 9 мм у списку немає.",
      "Дата неясна.",
    ]);
  });

  it("тип, якого немає в довіднику, не підміняємо: зауваження моделі лишається", () => {
    const input = parsed({ ice_type: null, unclear: ["Лід 5 мм у списку немає."] });
    expect(reconcileIceType("Горіх 5мм 40кг", input, TYPES)).toBe(input);
  });

  it("кілька типів у тексті чи жодного: нічого не вгадуємо", () => {
    const several = parsed({ ice_type: "16mm", extra_ice: [], unclear: [] });
    expect(reconcileIceType("Горіх 16 мм 10 кг і 3 мм 5 кг", several, TYPES)).toBe(several);
    const none = parsed({ ice_type: "16mm" });
    expect(reconcileIceType("Горіх 40кг завтра", none, TYPES)).toBe(none);
  });

  it("названий тип є серед додаткових видів моделі: нічого не міняємо", () => {
    const input = parsed({
      ice_type: "16mm",
      extra_ice: [{ ice_type: "3mm", kg_sold: 5 }],
    });
    expect(reconcileIceType("Горіх 5 кг 3 мм", input, TYPES)).toBe(input);
  });

  it("слабкий «блок» не замінює тип, який уже вказала модель", () => {
    const input = parsed({ ice_type: "16mm" });
    expect(reconcileIceType("Горіх 40кг, блок А, під'їзд 2", input, TYPES)).toBe(input);
  });

  it("типи з незвичною назвою не розпізнаються, а довідник без них не ламається", () => {
    const types = [...TYPES, { code: "flakes", name: "Лусочки" }];
    expect(iceCodesInText("Горіх лусочки 40кг", types)).toEqual([]);
    expect(iceCodesInText("Горіх 3мм", [])).toEqual([]);
  });
});
