"use client";

import { useState } from "react";
import SegmentedControl from "../shared/chips/SegmentedControl";
import type { NpActions } from "./npTypes";
import SenderForm from "./SenderForm";

interface CabinetSenderPickerProps {
  locations: { locationId: string; name: string; phone: string | null }[];
  actions: Pick<
    NpActions,
    "loadSenders" | "loadSenderDetails" | "saveSender" | "searchCities" | "searchWarehouses"
  >;
}

/**
 * Вміст вікна «Завантажити з кабінету Нової Пошти» (D351), як кнопка в прототипі: обрати локацію й
 * того самого відправника зі списку акаунта, що й у вікні картки локації.
 */
export default function CabinetSenderPicker({ locations, actions }: CabinetSenderPickerProps) {
  const [locationId, setLocationId] = useState(locations[0]?.locationId ?? "");
  const current = locations.find((location) => location.locationId === locationId);
  return (
    <div className="flex flex-col gap-4">
      {locations.length > 1 ? (
        <SegmentedControl
          label="Локація"
          variant="soft"
          fullWidth
          value={locationId}
          onChange={setLocationId}
          options={locations.map((location) => ({
            value: location.locationId,
            label: location.name,
          }))}
        />
      ) : null}
      {current ? (
        <SenderForm
          key={current.locationId}
          locationId={current.locationId}
          currentPhone={current.phone}
          actions={actions}
        />
      ) : null}
    </div>
  );
}
