import NpSettingsContent from "../npPage/NpSettingsContent";
import type { NpActions } from "../npPage/npTypes";

interface NpPreviewProps {
  formAction: NpActions["check"];
  loadSenders: NpActions["loadSenders"];
  loadSenderDetails: NpActions["loadSenderDetails"];
  sync: NpActions["sync"];
  searchCities: NpActions["searchCities"];
  searchWarehouses: NpActions["searchWarehouses"];
}

/** Екран «Нова Пошта» з вигаданими даними для каталогу `/ui-kit`. */
export default function NpPreview({
  formAction,
  loadSenders,
  loadSenderDetails,
  sync,
  searchCities,
  searchWarehouses,
}: NpPreviewProps) {
  return (
    <NpSettingsContent
      actions={{
        check: formAction,
        loadSenders,
        loadSenderDetails,
        saveSender: formAction,
        loadThirdParties: loadSenders,
        saveThirdParty: formAction,
        searchCities,
        searchWarehouses,
        saveWeight: formAction,
        sync,
        autoResolve: formAction,
        trackAll: formAction,
      }}
      tracking={{ lastFinishedAt: "2026-11-17T09:45:00.000Z", lastChecked: 12, active: 12 }}
      sync={{
        phase: "idle",
        page: 1,
        lastFinishedAt: "2026-11-17T04:10:00.000Z",
        citiesCount: 28_000,
        warehousesCount: 34_500,
        storedCities: 28_000,
        storedWarehouses: 34_500,
      }}
      unresolved={{
        total: 2,
        items: [
          {
            id: "a1",
            clientId: "c1",
            clientName: "ФОП Іваненко",
            kindLabel: "Склад Нової Пошти",
            text: "Березівка, відділення № 3",
          },
          {
            id: "a2",
            clientId: "c2",
            clientName: "Кафе «Вогник»",
            kindLabel: "Адреса Нової Пошти",
            text: "Львів, вул. Тестова, 1",
          },
        ],
      }}
      view={{
        hasKey: true,
        lastCheck: {
          ok: true,
          at: "2026-11-17T09:30:00.000Z",
          message: "З’єднання працює. Відправників у вашому акаунті: 2.",
        },
        locations: [
          {
            locationId: "l1",
            code: "kyiv",
            name: "Київ",
            isConfigured: true,
            phone: "+380501234567",
            senderName: "ФОП Коваль О. І.",
            contactName: "Коваль Олена",
            addressName: "Київ, відділення № 5",
            thirdPartyName: "ТОВ «Приклад»",
          },
          {
            locationId: "l2",
            code: "lviv",
            name: "Львів",
            isConfigured: false,
            phone: null,
            senderName: null,
            contactName: null,
            addressName: null,
            thirdPartyName: null,
          },
        ],
        boxTypes: [
          { id: "t1", name: "Довгий 46 л", emptyWeightKg: "2.500" },
          { id: "t2", name: "Малий 19 л", emptyWeightKg: null },
        ],
      }}
    />
  );
}
