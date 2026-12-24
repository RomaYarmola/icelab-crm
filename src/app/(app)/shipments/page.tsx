import type { Metadata } from "next";
import {
  createScanSheetsAction,
  createShipmentStepAction,
  saveRecipientAction,
} from "@/app/(app)/shipments/actions";
import { deleteShipmentAction } from "@/app/(app)/orders/shipment-actions";
import ShipmentDayContent from "@/components/shipmentsPage/ShipmentDayContent";
import { getDb } from "@/db/client";
import { requireUser } from "@/server/auth";
import { getLocationFilter } from "@/server/location-filter";
import { can } from "@/server/permissions";
import { listScanSheets } from "@/server/np/scan-sheets";
import { listShipmentDay } from "@/server/np/shipment-day";
import { todayIso } from "@/utils/isoDate";
import { parseDayParam } from "@/utils/productionParams";

export const metadata: Metadata = { title: "Накладні" };

/**
 * «ТТН на день» (ТЗ 6.8): замовлення Нової Пошти на дату з адресою, вагою й тим, чого бракує.
 * День з адреси (`?date=`), локація з вибору в шапці (старший локації бачить лише свою).
 */
export default async function ShipmentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  const today = todayIso();
  const date = parseDayParam(await searchParams, today);
  const location = await getLocationFilter();
  const query = { date, locationId: location.selectedId ?? undefined };
  const [day, scanSheets] = await Promise.all([
    listShipmentDay(getDb(), user, query),
    listScanSheets(getDb(), user, query),
  ]);
  return (
    <ShipmentDayContent
      day={day}
      today={today}
      scanSheets={scanSheets}
      actions={{
        createStep: createShipmentStepAction,
        saveRecipient: saveRecipientAction,
        removeShipment: deleteShipmentAction,
        createScanSheets: createScanSheetsAction,
      }}
      canExport={can(user.role, "excel_export", "write")}
    />
  );
}
