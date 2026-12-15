"use client";

import {
  PRODUCTION_SORT_LABELS,
  PRODUCTION_SORT_MODES,
  type ProductionSortMode,
} from "@/constants/production";
import Chip from "../shared/chips/Chip";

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
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Порядок карток">
      {PRODUCTION_SORT_MODES.map((option) => (
        <Chip key={option} selected={mode === option} onClick={() => onChange(option)}>
          {PRODUCTION_SORT_LABELS[option]}
        </Chip>
      ))}
    </div>
  );
}
