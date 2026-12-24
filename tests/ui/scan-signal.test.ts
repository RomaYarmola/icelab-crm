import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const started: { frequency: number; at: number }[] = [];
const created = vi.fn();
const resume = vi.fn(() => Promise.resolve());

class FakeAudioContext {
  state = "running";
  currentTime = 0;
  destination = {};
  resume = resume;
  constructor() {
    created();
  }
  createOscillator() {
    const node = {
      type: "sine",
      frequency: { value: 0 },
      connect: (next: unknown) => next,
      start: (at: number) => started.push({ frequency: node.frequency.value, at }),
      stop: () => {},
    };
    return node;
  }
  createGain() {
    return {
      gain: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
      connect: (next: unknown) => next,
    };
  }
}

describe("сигнал сканера боксів (D394)", () => {
  const vibrate = vi.fn();
  beforeEach(() => {
    vi.resetModules();
    started.length = 0;
    vi.clearAllMocks();
    vi.stubGlobal("window", { AudioContext: FakeAudioContext });
    vi.stubGlobal("navigator", { vibrate });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("прийнято: один писк і одна вібрація; не прийнято: два гудки й подвійна вібрація", async () => {
    const { scanSignal } = await import("@/components/boxesPage/scanSignal");
    scanSignal("ok");
    expect(started).toEqual([{ frequency: 2000, at: 0 }]);
    expect(vibrate).toHaveBeenLastCalledWith(150);
    started.length = 0;
    scanSignal("error");
    expect(started).toHaveLength(2);
    expect(vibrate).toHaveBeenLastCalledWith([150, 80, 150]);
  });

  it("звуковий канал один на всі скани, вмикається натисканням", async () => {
    const { unlockSound } = await import("@/utils/sound");
    const { scanSignal } = await import("@/components/boxesPage/scanSignal");
    unlockSound();
    expect(resume).toHaveBeenCalledTimes(1);
    scanSignal("ok");
    scanSignal("ok");
    expect(created).toHaveBeenCalledTimes(1);
  });

  it("без звуку й вібрації в браузері (iPhone без vibrate) помилки немає", async () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", {});
    const { scanSignal } = await import("@/components/boxesPage/scanSignal");
    expect(() => scanSignal("ok")).not.toThrow();
  });

  it("сканер вмикає звук до завантаження камери й подає сигнал, коли сервер відмовив", () => {
    const source = readFileSync("src/components/boxesPage/BoxScanner.tsx", "utf8");
    const start = source.indexOf("async function startCamera()");
    expect(source.indexOf("unlockSound();", start)).toBeLessThan(source.indexOf("await", start));
    expect(source).toMatch(/outcome\.result === "error"\)\) \{\s+scanSignal\("error"\);/);
  });
});
