"use client";

import { useState } from "react";
import type { ProductionSortMode } from "@/constants/production";
import IconButton from "../shared/buttons/IconButton";
import SoundIcon from "../shared/icons/SoundIcon";
import Modal from "../shared/modal/Modal";
import Text from "../shared/texts/Text";
import DeviceToggles from "./DeviceToggles";
import { useDeviceFlag } from "./deviceSettings";
import ProductionSortControl from "./ProductionSortControl";

interface ProductionSignalButtonProps {
  sortMode: ProductionSortMode;
  onSortChange: (mode: ProductionSortMode) => void;
}

/**
 * Значок звуку в рядку керування цехом (D347), як у прототипі: звук, вібрація й порядок карток у
 * вікні, щоб керування вміщалось одним рядком. Синій, коли звук увімкнений.
 */
export default function ProductionSignalButton({
  sortMode,
  onSortChange,
}: ProductionSignalButtonProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [sound] = useDeviceFlag("sound");
  return (
    <>
      <IconButton
        label="Звук і порядок карток"
        variant="outline"
        size="sm"
        className={sound ? "text-blue" : undefined}
        onClick={() => setIsOpen(true)}
      >
        <SoundIcon className="size-4.5" />
      </IconButton>
      <Modal isOpen={isOpen} onClose={() => setIsOpen(false)} title="Звук і порядок карток">
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <Text variant="muted">Сигнал про нове замовлення на цьому пристрої</Text>
            <DeviceToggles />
          </div>
          <div className="flex flex-col gap-2">
            <Text variant="muted">Порядок карток</Text>
            <ProductionSortControl mode={sortMode} onChange={onSortChange} />
          </div>
        </div>
      </Modal>
    </>
  );
}
