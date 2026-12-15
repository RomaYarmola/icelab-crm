import { describe, expect, it } from "vitest";
import { placeIsOnlyLabel, textNamesAddress } from "@/server/intake/saved-address";

describe("адреса клієнта за назвою в тексті заявки (D305)", () => {
  it("«доставка на виробництво»: назва адреси з відмінками й прийменниками", () => {
    expect(textNamesAddress("125кг 2мм доставка на виробництво 16-го грудня", "Виробництво")).toBe(
      true,
    );
    expect(textNamesAddress("доставка на виробництва", "Виробництво")).toBe(true);
    expect(textNamesAddress("Доставка на ВИРОБНИЦТВО до 12", "виробництво")).toBe(true);
    expect(textNamesAddress("везти до складу", "Склад")).toBe(true);
    expect(textNamesAddress("200кг в офіс завтра", "Офіс Поділ")).toBe(true);
    expect(textNamesAddress("доставка виробництво", "Виробництво")).toBe(true);
  });

  it("назва з кількох слів: достатньо першого слова кирилицею", () => {
    expect(textNamesAddress("доставка на виробництво", "Виробництво Leoni")).toBe(true);
    expect(textNamesAddress("на велику васильківську 29", "Велика Васильківська 29")).toBe(true);
  });

  it("без прийменника, чужі слова й короткі чи латинські назви не збігаються", () => {
    expect(textNamesAddress("виробництво завтра 100кг", "Виробництво")).toBe(false);
    expect(textNamesAddress("велика партія 100кг", "Велика Васильківська 29")).toBe(false);
    expect(textNamesAddress("на складний ремонт", "Склад")).toBe(false);
    expect(textNamesAddress("доставка на виробничу ділянку", "Виробництво")).toBe(false);
    expect(textNamesAddress("доставка в бар", "Бар Punkraft")).toBe(false);
    expect(textNamesAddress("доставка на Punkraft", "Punkraft")).toBe(false);
    expect(textNamesAddress("доставка на склад", "")).toBe(false);
  });

  it("місце з тексту, що каже лише назву адреси, окремого тексту не потребує", () => {
    expect(placeIsOnlyLabel("виробництво", "Виробництво Leoni")).toBe(true);
    expect(placeIsOnlyLabel("на склад", "Склад")).toBe(true);
    expect(placeIsOnlyLabel("виробництво, вхід з двору", "Виробництво")).toBe(false);
    expect(placeIsOnlyLabel("", "Виробництво")).toBe(false);
  });
});
