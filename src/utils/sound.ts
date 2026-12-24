/**
 * Короткі звукові сигнали без файлів: спільний звуковий канал сторінки для «Виробництва» (D65) і
 * сканера боксів (D110, D394). Браузер дозволяє звук лише після дотику до сторінки, а iPhone лише
 * каналу, який увімкнули під час самого дотику. Тому канал один на сторінку, і його вмикає кнопка.
 */

type AudioWindow = Window & { webkitAudioContext?: typeof AudioContext };

export type Tone = {
  frequency: number;
  /** Коли почати й скільки звучати, у секундах. */
  at?: number;
  duration: number;
  /** Гучність від 0 до 1. */
  volume: number;
  type?: OscillatorType;
};

let audioContext: AudioContext | null = null;

function context(): AudioContext | null {
  const Ctor = window.AudioContext ?? (window as AudioWindow).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioContext || audioContext.state === "closed") audioContext = new Ctor();
  return audioContext;
}

/** Дозволяє звук на сторінці. Викликайте просто в обробнику натискання, до будь-якого `await`. */
export function unlockSound(): void {
  try {
    context()
      ?.resume()
      .catch(() => {});
  } catch {
    // Звуку немає: екран показує те саме кольором і текстом.
  }
}

/** Грає тони. Якщо звук не дозволено чи не вдався, мовчить без помилки. */
export function playTones(tones: Tone[]): void {
  try {
    const ctx = context();
    if (!ctx) return;
    ctx.resume().catch(() => {});
    for (const { frequency, at = 0, duration, volume, type = "sine" } of tones) {
      const start = ctx.currentTime + at;
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = type;
      oscillator.frequency.value = frequency;
      // Плавний початок і кінець, щоб динамік не клацав.
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(volume, start + 0.01);
      gain.gain.setValueAtTime(volume, start + duration * 0.6);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      oscillator.connect(gain).connect(ctx.destination);
      oscillator.start(start);
      oscillator.stop(start + duration + 0.02);
    }
  } catch {
    // Звук не вдався: екран показує те саме кольором і текстом.
  }
}

/** Вібрація. На iPhone браузер її не дає, там виклик нічого не робить. */
export function vibrate(pattern: number | number[]): void {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // Вібрації немає.
  }
}
