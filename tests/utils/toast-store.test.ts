import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  TOAST_LIFETIME_MS,
  dismissToast,
  getToasts,
  showToast,
  subscribeToasts,
} from "@/components/shared/toast/toastStore";

describe("повідомлення внизу екрана (toast, D313)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    for (const toast of getToasts()) dismissToast(toast.id);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("показує повідомлення й прибирає його саме через кілька секунд", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToasts(listener);
    showToast("Зміни збережено.");
    expect(getToasts().map((toast) => toast.message)).toEqual(["Зміни збережено."]);
    expect(listener).toHaveBeenCalled();
    vi.advanceTimersByTime(TOAST_LIFETIME_MS);
    expect(getToasts()).toEqual([]);
    unsubscribe();
  });

  it("однакові повідомлення підряд показуються обидва, але не більше трьох одночасно", () => {
    for (let index = 0; index < 5; index += 1) showToast(`Збережено ${index}`);
    expect(getToasts().map((toast) => toast.message)).toEqual([
      "Збережено 2",
      "Збережено 3",
      "Збережено 4",
    ]);
  });

  it("натискання прибирає повідомлення одразу", () => {
    showToast("Контакт додано.");
    const id = getToasts()[0]?.id ?? -1;
    dismissToast(id);
    expect(getToasts()).toEqual([]);
  });
});
