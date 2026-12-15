import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import ClientForm, { EMPTY_CLIENT_DEFAULTS } from "@/components/clientsPage/ClientForm";
import { paymentKindForClient } from "@/constants/orders";
import { INITIAL_FORM_STATE } from "@/utils/formState";

/** «Звичайний спосіб оплати» в картці клієнта (D302): правило вибору й поле у формі. */

describe("paymentKindForClient: спосіб оплати для клієнта", () => {
  it("звичайний спосіб з картки сильніший за тип клієнта", () => {
    expect(paymentKindForClient({ usualPaymentKind: "cash", legalType: "company" })).toBe("cash");
    expect(paymentKindForClient({ usualPaymentKind: "company", legalType: "fop" })).toBe("company");
    expect(paymentKindForClient({ usualPaymentKind: "fop", legalType: "person" })).toBe("fop");
  });

  it("без звичайного способу береться тип клієнта (D258)", () => {
    expect(paymentKindForClient({ usualPaymentKind: null, legalType: "fop" })).toBe("fop");
    expect(paymentKindForClient({ legalType: "company" })).toBe("company");
  });

  it("фізособа, порожній тип і «Не вказано» лишають вибір менеджеру", () => {
    expect(paymentKindForClient({ legalType: "person" })).toBe("");
    expect(paymentKindForClient({})).toBe("");
    expect(paymentKindForClient({ usualPaymentKind: "unknown", legalType: null })).toBe("");
    // «unknown» не перебиває тип: його в картці й не буває, але й не губить тип.
    expect(paymentKindForClient({ usualPaymentKind: "unknown", legalType: "fop" })).toBe("fop");
  });
});

describe("поле «Звичайний спосіб оплати» у формі клієнта", () => {
  const options = {
    regions: [],
    iceTypes: [],
    applications: [],
    statuses: [],
    sources: [],
    boxTypes: [],
    managers: [],
    activeStatusId: null,
  };
  const render = (usualPaymentKind: string) =>
    renderToStaticMarkup(
      createElement(ClientForm, {
        mode: "edit",
        clientId: "c1",
        code: "АА1",
        options,
        defaults: { ...EMPTY_CLIENT_DEFAULTS, name: "Бар", usualPaymentKind },
        action: async () => INITIAL_FORM_STATE,
        submitLabel: "Зберегти",
      }),
    );

  it("є поле з трьома способами й «Не вказано»", () => {
    const markup = render("");
    expect(markup).toContain("Звичайний спосіб оплати");
    expect(markup).toContain('name="usualPaymentKind"');
    for (const label of ["Не вказано", "Готівка", "ФОП", "ТОВ"]) expect(markup).toContain(label);
    // «Не вказано» як окремий вибір тут лише один: у списку немає службового значення.
    expect(markup).not.toContain('value="unknown"');
  });

  it("показує вибраний у картці спосіб", () => {
    // Власний список: вибране значення лежить у прихованому полі з тим самим ім'ям.
    const chosen = (markup: string) =>
      markup.match(/name="usualPaymentKind"\s+value="([^"]*)"/)?.[1];
    expect(chosen(render("cash"))).toBe("cash");
    expect(chosen(render("company"))).toBe("company");
    expect(chosen(render(""))).toBe("");
  });
});
