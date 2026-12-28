import { describe, expect, it } from "vitest";
import type { OrderStatus } from "@/constants/constants";
import {
  allowedTransitions,
  BULK_TARGETS,
  bulkTarget,
  canBulkChange,
  canDeleteDraft,
  checkTransition,
  editPolicy,
  isLikelyDuplicate,
  isReadyToClose,
  nextStatus,
  previousStatus,
  STATUS_FLOW,
  suggestMarkupPercent,
  transitionOptions,
} from "@/server/order-rules";
import { USER_ROLES, type UserRole } from "@/server/permissions";

const ALL_STATUSES: OrderStatus[] = [...STATUS_FLOW, "cancelled"];
const WEB_ROLES = USER_ROLES.filter((role) => role !== "driver");

const forwardWho: Record<string, UserRole[]> = {
  confirmed: ["owner", "manager"],
  packed: ["owner", "location_lead", "production"],
  shipped: ["owner", "manager", "location_lead"],
  paid: ["owner"],
};

describe("ланцюжок статусів (D51)", () => {
  it("порядок і сусіди", () => {
    expect(STATUS_FLOW).toEqual(["draft", "confirmed", "packed", "shipped", "paid", "closed"]);
    expect(nextStatus("draft")).toBe("confirmed");
    expect(nextStatus("closed")).toBeNull();
    expect(nextStatus("cancelled")).toBeNull();
    expect(previousStatus("confirmed")).toBe("draft");
    expect(previousStatus("draft")).toBeNull();
    expect(previousStatus("cancelled")).toBeNull();
  });

  it("«У виробництві» більше не ставлять, а старе поводиться як підтверджене (D384)", () => {
    for (const from of ALL_STATUSES) {
      for (const role of USER_ROLES) {
        expect(checkTransition(from, "in_production", role).ok, `${from} ${role}`).toBe(false);
      }
    }
    expect(nextStatus("in_production")).toBe("packed");
    expect(previousStatus("in_production")).toBe("confirmed");
    for (const role of USER_ROLES) {
      expect(checkTransition("in_production", "packed", role).ok, role).toBe(
        checkTransition("confirmed", "packed", role).ok,
      );
    }
  });
});

describe("кроки вперед: хто що може", () => {
  for (const [to, roles] of Object.entries(forwardWho)) {
    const from = previousStatus(to as OrderStatus)!;
    it(`${from} → ${to}: ${roles.join(", ")}`, () => {
      for (const role of USER_ROLES) {
        const check = checkTransition(from, to as OrderStatus, role);
        expect(check.ok, `${role}`).toBe(roles.includes(role));
        if (check.ok) expect(check.kind).toBe("forward");
      }
    });
  }

  it("«Оплачено» вручну потребує примітки, решта кроків вперед ні", () => {
    for (const [to, roles] of Object.entries(forwardWho)) {
      const check = checkTransition(
        previousStatus(to as OrderStatus)!,
        to as OrderStatus,
        roles[0]!,
      );
      expect(check.ok && check.needsNote, to).toBe(to === "paid");
    }
  });

  it("«Закрито» ставить лише система, жодна роль", () => {
    for (const role of USER_ROLES) {
      expect(checkTransition("paid", "closed", role).ok, role).toBe(false);
    }
    expect(checkTransition("paid", "closed", "system")).toEqual({
      ok: true,
      kind: "forward",
      needsNote: false,
    });
  });

  it("пропускати статуси не можна, навіть власнику", () => {
    expect(checkTransition("draft", "packed", "owner").ok).toBe(false);
    expect(checkTransition("confirmed", "shipped", "owner").ok).toBe(false);
    expect(checkTransition("draft", "closed", "system").ok).toBe(false);
  });

  it("той самий статус і невідомі пари відхиляються", () => {
    for (const status of ALL_STATUSES)
      expect(checkTransition(status, status, "owner").ok).toBe(false);
    expect(checkTransition("cancelled", "confirmed", "owner").ok).toBe(false);
    expect(checkTransition("closed", "cancelled", "owner").ok).toBe(false);
  });
});

describe("скасування", () => {
  it("до «Відправлено» власник і менеджер, причина обов'язкова", () => {
    for (const from of ["draft", "confirmed", "in_production", "packed"] as const) {
      for (const role of USER_ROLES) {
        const check = checkTransition(from, "cancelled", role);
        expect(check.ok, `${from} ${role}`).toBe(role === "owner" || role === "manager");
        if (check.ok) expect(check).toEqual({ ok: true, kind: "cancel", needsNote: true });
      }
    }
  });

  it("після відправлення лише власник", () => {
    for (const from of ["shipped", "paid"] as const) {
      for (const role of USER_ROLES) {
        expect(checkTransition(from, "cancelled", role).ok, `${from} ${role}`).toBe(
          role === "owner",
        );
      }
    }
  });

  it("закрите і скасоване вже не скасувати", () => {
    for (const role of USER_ROLES) {
      expect(checkTransition("closed", "cancelled", role).ok).toBe(false);
      expect(checkTransition("cancelled", "cancelled", role).ok).toBe(false);
    }
  });
});

describe("крок назад", () => {
  it("лише власник, на один статус, з приміткою (крім «Повернути в роботу», D73)", () => {
    for (const from of [
      "confirmed",
      "in_production",
      "packed",
      "shipped",
      "paid",
      "closed",
    ] as const) {
      const to = previousStatus(from)!;
      for (const role of USER_ROLES) {
        const check = checkTransition(from, to, role);
        const allowed = role === "owner" || (from === "packed" && role === "location_lead");
        expect(check.ok, `${from} ${role}`).toBe(allowed);
        if (check.ok) expect(check).toEqual({ ok: true, kind: "back", needsNote: true });
      }
    }
  });

  it("«Повернути в роботу» з «Запаковано»: власник і старший локації, виробництво ні (D73)", () => {
    for (const role of USER_ROLES) {
      const check = checkTransition("packed", "confirmed", role);
      expect(check.ok, role).toBe(role === "owner" || role === "location_lead");
      if (!check.ok) expect(check.reason).toContain("власник або старший локації");
    }
    expect(
      allowedTransitions("packed", "location_lead").map((transition) => transition.to),
    ).toEqual(["shipped", "confirmed"]);
    // Інші кроки назад старшому локації недоступні.
    expect(checkTransition("in_production", "confirmed", "location_lead").ok).toBe(false);
    expect(checkTransition("shipped", "packed", "location_lead").ok).toBe(false);
  });

  it("скасоване повертають у чернетку власник і менеджер, відправлене лише власник (D410)", () => {
    for (const role of USER_ROLES) {
      expect(checkTransition("cancelled", "draft", role).ok, role).toBe(
        role === "owner" || role === "manager",
      );
      expect(checkTransition("cancelled", "draft", role, { wasShipped: true }).ok, role).toBe(
        role === "owner",
      );
    }
    expect(checkTransition("cancelled", "confirmed", "owner").ok).toBe(false);
  });

  it("з чернетки назад нікуди, зі скасованого лише в чернетку", () => {
    expect(checkTransition("draft", "cancelled", "owner").ok).toBe(true);
    expect(allowedTransitions("cancelled", "owner")).toEqual([
      { from: "cancelled", to: "draft", kind: "restore" },
    ]);
    expect(allowedTransitions("closed", "owner")).toEqual([
      { from: "closed", to: "paid", kind: "back" },
    ]);
  });
});

describe("кнопки переходів на картці", () => {
  it("менеджер у чернетці: підтвердити або скасувати", () => {
    expect(allowedTransitions("draft", "manager").map((t) => t.to)).toEqual([
      "confirmed",
      "cancelled",
    ]);
  });

  it("власник зі старого «У виробництві»: далі, назад чи скасувати", () => {
    expect(allowedTransitions("in_production", "owner").map((t) => t.to)).toEqual([
      "packed",
      "confirmed",
      "cancelled",
    ]);
  });

  it("виробництво бачить лише свої кроки", () => {
    expect(allowedTransitions("confirmed", "production").map((t) => t.to)).toEqual(["packed"]);
    expect(allowedTransitions("in_production", "production").map((t) => t.to)).toEqual(["packed"]);
    expect(allowedTransitions("draft", "production")).toEqual([]);
    expect(allowedTransitions("packed", "accountant")).toEqual([]);
  });

  it("кожен перехід із кнопок справді дозволений правилами", () => {
    for (const from of ALL_STATUSES) {
      for (const role of WEB_ROLES) {
        for (const transition of allowedTransitions(from, role)) {
          expect(checkTransition(transition.from, transition.to, role).ok).toBe(true);
        }
      }
    }
  });
});

describe("що можна змінювати (D58)", () => {
  it("власник і менеджер вільно міняють замовлення, доки воно не запаковане (D384)", () => {
    for (const status of ["draft", "confirmed", "in_production"] as const) {
      for (const role of ["owner", "manager"] as const) {
        expect(editPolicy(status, role).core, `${status} ${role}`).toBe("free");
      }
    }
  });

  it("у запакованому основні поля лише власник із приміткою", () => {
    expect(editPolicy("packed", "owner").core).toBe("owner_note");
    expect(editPolicy("packed", "manager").core).toBe("none");
  });

  it("після відправлення, у закритих і скасованих основне не міняється ніким", () => {
    for (const status of ["shipped", "paid", "closed", "cancelled"] as const) {
      for (const role of USER_ROLES)
        expect(editPolicy(status, role).core, `${status} ${role}`).toBe("none");
    }
  });

  it("ціна: у чернетці власник і менеджер, після підтвердження лише власник (D52)", () => {
    expect(editPolicy("draft", "manager").price).toBe("free");
    expect(editPolicy("draft", "owner").price).toBe("free");
    expect(editPolicy("confirmed", "manager").price).toBe("none");
    for (const status of ["confirmed", "in_production", "packed", "shipped", "paid"] as const) {
      expect(editPolicy(status, "owner").price, status).toBe("override");
    }
    for (const status of ["closed", "cancelled"] as const)
      expect(editPolicy(status, "owner").price).toBe("none");
    for (const role of ["location_lead", "production", "accountant", "driver"] as const) {
      for (const status of ALL_STATUSES)
        expect(editPolicy(status, role).price, `${status} ${role}`).toBe("none");
    }
  });

  it("старший локації змінює лише «виготовити» і коментар", () => {
    for (const status of ["confirmed", "in_production", "packed"] as const) {
      expect(editPolicy(status, "location_lead")).toEqual({
        core: "none",
        price: "none",
        produce: true,
        comment: true,
        internalComment: false,
      });
    }
    expect(editPolicy("draft", "location_lead").produce).toBe(false);
    expect(editPolicy("shipped", "location_lead").produce).toBe(false);
  });

  it("виробництво, бухгалтер і водій нічого не міняють", () => {
    for (const role of ["production", "accountant", "driver"] as const) {
      for (const status of ALL_STATUSES) {
        expect(editPolicy(status, role), `${status} ${role}`).toEqual({
          core: "none",
          price: "none",
          produce: false,
          comment: false,
          internalComment: false,
        });
      }
    }
  });

  it("видалити можна лише чернетку, власник і менеджер", () => {
    for (const status of ALL_STATUSES) {
      for (const role of USER_ROLES) {
        expect(canDeleteDraft(status, role), `${status} ${role}`).toBe(
          status === "draft" && (role === "owner" || role === "manager"),
        );
      }
    }
  });
});

describe("надбавка (D53, змінено 20.11.2026)", () => {
  it("без окремої надбавки в картці клієнта 0%, хоч би яка доставка чи застосування", () => {
    expect(suggestMarkupPercent({ clientOverridePercent: null })).toBe(0);
  });

  it("береться окрема надбавка з картки клієнта, навіть нуль", () => {
    expect(suggestMarkupPercent({ clientOverridePercent: 10 })).toBe(10);
    expect(suggestMarkupPercent({ clientOverridePercent: 5 })).toBe(5);
    expect(suggestMarkupPercent({ clientOverridePercent: 0 })).toBe(0);
  });
});

describe("закриття і дублі", () => {
  it("закривається лише оплачене замовлення без боргу по боксах", () => {
    for (const status of ALL_STATUSES) {
      expect(isReadyToClose({ status }), status).toBe(status === "paid");
    }
    expect(isReadyToClose({ status: "paid" }, 2)).toBe(false);
  });

  const order = {
    id: "a",
    clientId: "c1",
    orderDate: "2026-11-13",
    iceTypeId: "ice16",
    status: "draft" as const,
  };

  it("той самий клієнт, дата й тип льоду це схоже замовлення", () => {
    expect(isLikelyDuplicate(order, { ...order, id: "b" })).toBe(true);
    expect(isLikelyDuplicate(order, { ...order, id: "b", status: "paid" })).toBe(true);
  });

  it("інша дата, клієнт чи тип льоду не збігаються", () => {
    expect(isLikelyDuplicate(order, { ...order, id: "b", orderDate: "2026-11-14" })).toBe(false);
    expect(isLikelyDuplicate(order, { ...order, id: "b", clientId: "c2" })).toBe(false);
    expect(isLikelyDuplicate(order, { ...order, id: "b", iceTypeId: "ice3" })).toBe(false);
    expect(isLikelyDuplicate(order, { ...order, id: "b", iceTypeId: null })).toBe(false);
  });

  it("скасоване, видалене й саме замовлення дублем не вважаються", () => {
    expect(isLikelyDuplicate(order, { ...order, id: "b", status: "cancelled" })).toBe(false);
    expect(isLikelyDuplicate(order, { ...order, id: "b", deleted: true })).toBe(false);
    expect(isLikelyDuplicate(order, order)).toBe(false);
  });
});

describe("кнопки переходів із приміткою", () => {
  it("менеджер у чернетці: підтвердити без примітки, скасувати з причиною", () => {
    expect(transitionOptions("draft", "manager")).toEqual([
      { to: "confirmed", kind: "forward", needsNote: false },
      { to: "cancelled", kind: "cancel", needsNote: true },
    ]);
  });

  it("власник у відправленому: «Оплачено» з приміткою, назад і скасування теж", () => {
    expect(transitionOptions("shipped", "owner")).toEqual([
      { to: "paid", kind: "forward", needsNote: true },
      { to: "packed", kind: "back", needsNote: true },
      { to: "cancelled", kind: "cancel", needsNote: true },
    ]);
  });

  it("бухгалтер і закрите замовлення: кнопок немає", () => {
    expect(transitionOptions("confirmed", "accountant")).toEqual([]);
    expect(transitionOptions("cancelled", "manager")).toEqual([
      { to: "draft", kind: "restore", needsNote: false },
    ]);
    expect(transitionOptions("cancelled", "manager", { wasShipped: true })).toEqual([]);
    expect(transitionOptions("cancelled", "production")).toEqual([]);
  });
});

describe("групова зміна статусу (D299)", () => {
  it("групою йдуть лише кроки вперед без примітки", () => {
    expect(BULK_TARGETS).toEqual(["confirmed", "packed", "shipped"]);
  });

  it("куди роль може перевести замовлення групою: той самий дозвіл, що на картці", () => {
    const table: Record<string, Partial<Record<OrderStatus, string | null>>> = {
      owner: {
        draft: "confirmed",
        confirmed: "packed",
        in_production: "packed",
        packed: "shipped",
      },
      manager: { draft: "confirmed", confirmed: null, in_production: null, packed: "shipped" },
      location_lead: {
        draft: null,
        confirmed: "packed",
        in_production: "packed",
        packed: "shipped",
      },
      production: {
        draft: null,
        confirmed: "packed",
        in_production: "packed",
        packed: null,
      },
      accountant: { draft: null, confirmed: null, in_production: null, packed: null },
    };
    for (const [role, expected] of Object.entries(table)) {
      for (const [from, to] of Object.entries(expected)) {
        expect(bulkTarget(from as OrderStatus, role as UserRole), `${role}: ${from}`).toBe(to);
      }
    }
  });

  it("«Оплачено» (потребує примітки), «Закрито» і скасоване групою не йдуть нікому", () => {
    for (const role of USER_ROLES) {
      for (const from of ["shipped", "paid", "closed", "cancelled"] as const) {
        expect(bulkTarget(from, role), `${role}: ${from}`).toBeNull();
      }
    }
  });

  it("кнопка «Вибрати» є в ролей, що мають хоч один груповий крок", () => {
    const withBulk = USER_ROLES.filter((role) => canBulkChange(role));
    expect(withBulk.sort()).toEqual(["location_lead", "manager", "owner", "production"]);
  });
});
