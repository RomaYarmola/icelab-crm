import BoxScanner from "@/components/boxesPage/BoxScanner";
import RouteModal from "@/components/shared/modal/RouteModal";

/**
 * Сканер боксів вікном поверх екрана, з якого його відкрили (D321), як у прототипі. З замовленням
 * (`?order=`) це «Сканування боксів» до нього, лише видача (D456). Напряму за адресою `/scan` лишається нейтральною
 * сторінкою на весь екран, що відкривається й без мережі (D112).
 */
export default async function ScanModal({
  searchParams,
}: {
  searchParams: Promise<{ order?: string }>;
}) {
  const { order } = await searchParams;
  return (
    <RouteModal title={order ? "Сканування боксів" : "Сканер боксів"} size="wide">
      <BoxScanner isForOrder={Boolean(order)} />
    </RouteModal>
  );
}
