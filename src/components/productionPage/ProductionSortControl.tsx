"use client";

import {
  PRODUCTION_SORT_LABELS,
  PRODUCTION_SORT_MODES,
  type ProductionSortMode,
} from "@/constants/production";
import SegmentedControl from "../shared/chips/SegmentedControl";

interface ProductionSortControlProps {
  mode: ProductionSortMode;
  onChange: (mode: ProductionSortMode) => void;
}

/**
 * Порядок карток (D301): «Нові зверху» або «За часом» (від раннього часу доставки чи самовивозу до
 * пізнього). Вибір пам'ятає пристрій, тож планшет на стіні лишається в тому порядку, який ввімкнули.
 */
export default function ProductionSortControl({ mode, onChange }: ProductionSortControlProps) {
  return (
    <SegmentedControl
      label="Порядок карток"
      value={mode}
      onChange={onChange}
      options={PRODUCTION_SORT_MODES.map((option) => ({
        value: option,
        label: PRODUCTION_SORT_LABELS[option],
      }))}
    />
  );
}
