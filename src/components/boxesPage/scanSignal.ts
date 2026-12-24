import { playTones, vibrate } from "@/utils/sound";

/**
 * Сигнал після скану (D110, D394): прийнято це один високий писк, як на касі, і одна вібрація;
 * не прийнято це два низькі гудки й подвійна вібрація.
 */
export function scanSignal(kind: "ok" | "error"): void {
  if (kind === "ok") {
    playTones([{ frequency: 2000, duration: 0.15, volume: 0.4, type: "square" }]);
    vibrate(150);
  } else {
    playTones([
      { frequency: 220, duration: 0.2, volume: 0.5, type: "square" },
      { frequency: 220, at: 0.28, duration: 0.2, volume: 0.5, type: "square" },
    ]);
    vibrate([150, 80, 150]);
  }
}
