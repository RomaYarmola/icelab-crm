import { describe, expect, it, vi } from "vitest";
import { MAX_EMPTY_ATTEMPTS, RATE_LIMIT_WAIT_MS, runNpSyncLoop } from "@/utils/npSyncLoop";

type Result = {
  status: "fresh" | "progress" | "limited" | "done";
  message: string;
  loadedPages?: number;
};

const ok = (result: Result) => ({ ok: true as const, result });
const limited = (loadedPages: number) => ok({ status: "limited", message: "чекаємо", loadedPages });

function run(steps: unknown[], isCancelled: () => boolean = () => false) {
  const step = vi.fn(() => Promise.resolve((steps.shift() ?? limited(0)) as never));
  const report = vi.fn();
  const wait = vi.fn(() => Promise.resolve());
  const done = runNpSyncLoop({ step, report, wait, isCancelled });
  return { done, step, report, wait };
}

describe("кнопка «Оновити зараз»: цикл довідників Нової Пошти (D284)", () => {
  it("обмеження запитів: чекає й продовжує до «готово»", async () => {
    const t = run([
      ok({ status: "progress", message: "сторінка 2" }),
      limited(1),
      limited(0),
      ok({ status: "done", message: "Довідники оновлено." }),
    ]);
    await t.done;
    expect(t.step).toHaveBeenCalledTimes(4);
    expect(t.wait.mock.calls).toEqual([[RATE_LIMIT_WAIT_MS], [RATE_LIMIT_WAIT_MS]]);
    expect(t.report).toHaveBeenCalledWith({ text: "чекаємо Не закривайте вкладку.", ok: true });
    expect(t.report).toHaveBeenLastCalledWith({ text: "Довідники оновлено.", ok: true });
  });

  it("жодної сторінки кілька разів підряд: зупиняється з поясненням", async () => {
    const t = run([]);
    await t.done;
    expect(t.step).toHaveBeenCalledTimes(MAX_EMPTY_ATTEMPTS);
    expect(t.wait).toHaveBeenCalledTimes(MAX_EMPTY_ATTEMPTS - 1);
    expect(t.report).toHaveBeenLastCalledWith({
      text: expect.stringContaining("досі обмежує запити"),
      ok: false,
    });
  });

  it("поки сторінки завантажуються, лічильник порожніх спроб починається спочатку", async () => {
    const steps = [
      ...Array.from({ length: MAX_EMPTY_ATTEMPTS - 1 }, () => limited(0)),
      limited(1),
      ...Array.from({ length: MAX_EMPTY_ATTEMPTS - 1 }, () => limited(0)),
      ok({ status: "done", message: "готово" }),
    ];
    const t = run(steps);
    await t.done;
    expect(t.report).toHaveBeenLastCalledWith({ text: "готово", ok: true });
  });

  it("інша помилка зупиняє одразу; пішли з екрана, тоді нових викликів немає", async () => {
    const failed = run([{ ok: false, message: "Ключ не налаштовано." }]);
    await failed.done;
    expect(failed.step).toHaveBeenCalledTimes(1);
    expect(failed.report).toHaveBeenLastCalledWith({ text: "Ключ не налаштовано.", ok: false });

    let calls = 0;
    const gone = run([limited(1), limited(1)], () => calls++ > 0);
    await gone.done;
    expect(gone.step).toHaveBeenCalledTimes(1);
  });
});
