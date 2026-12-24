import { playTones, vibrate } from "@/utils/sound";

/**
 * Сигнал про нове замовлення (D65): короткий звук і вібрація. Браузер дозволяє звук лише після
 * першого дотику до сторінки, тому вмикається він кнопкою. Вібрації на iPhone немає, там вона
 * мовчки нічого не робить.
 */

/** Два коротких тони. Викликайте після дотику користувача (кнопка «Звук»), інакше браузер промовчить. */
export function playAlertSound(): void {
  playTones([
    { frequency: 660, duration: 0.18, volume: 0.25 },
    { frequency: 880, at: 0.22, duration: 0.18, volume: 0.25 },
  ]);
}

export function vibrateAlert(): void {
  vibrate([200, 100, 200]);
}
