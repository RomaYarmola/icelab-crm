"use client";

import { useSyncExternalStore } from "react";
import { playAlertSound, vibrateAlert } from "./alerts";
import { useDeviceFlag } from "./deviceSettings";
import Switch from "../shared/customizedInput/Switch";

const subscribeNever = () => () => undefined;
const canVibrate = () => typeof navigator.vibrate === "function";

/**
 * Звук і вібрація при новому замовленні (D65): за бажанням, вимкнені за замовчуванням. Звук
 * вмикається дотиком до перемикача (браузер інакше не дозволить грати), і одразу лунає для прикладу.
 * Налаштування пам'ятає пристрій. Вібрацію показуємо лише там, де вона є (на iPhone її немає).
 */
export default function DeviceToggles() {
  const [sound, setSound] = useDeviceFlag("sound");
  const [vibration, setVibration] = useDeviceFlag("vibration");
  const vibrationAvailable = useSyncExternalStore(subscribeNever, canVibrate, () => false);

  return (
    <div className="flex flex-wrap gap-x-6" role="group" aria-label="Сигнал про нове замовлення">
      <Switch
        label="Звук"
        checked={sound}
        onChange={(event) => {
          const next = event.target.checked;
          setSound(next);
          if (next) playAlertSound();
        }}
      />
      {vibrationAvailable ? (
        <Switch
          label="Вібрація"
          checked={vibration}
          onChange={(event) => {
            const next = event.target.checked;
            setVibration(next);
            if (next) vibrateAlert();
          }}
        />
      ) : null}
    </div>
  );
}
