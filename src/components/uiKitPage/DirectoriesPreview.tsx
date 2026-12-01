import type { Directory, DirectoryKind } from "@/server/directories";
import type { FormState } from "@/utils/formState";
import DirectoriesContent from "../directoriesPage/DirectoriesContent";

/** Екран «Довідники» з вигаданими даними для `/ui-kit/shell/owner?screen=directories&tab=…`. */
const DIRECTORIES: Directory[] = [
  {
    kind: "ice_types",
    label: "Типи льоду",
    items: [
      { id: "i1", code: "2mm", name: "2 мм", isActive: true, isService: false },
      { id: "i2", code: "3mm", name: "3 мм", isActive: true, isService: false },
      { id: "i3", code: "16mm", name: "16 мм", isActive: true, isService: false },
      { id: "i4", code: "19mm", name: "19 мм", isActive: false, isService: false },
      { id: "i5", code: "block", name: "Блок", isActive: true, isService: false },
    ],
  },
  {
    kind: "box_types",
    label: "Типи тари",
    items: [
      {
        id: "b1",
        code: "mini_9",
        name: "Міні 9 л",
        isActive: true,
        isService: false,
        box: { kind: "ice", capacityKg: "6.000", volumeL: 9 },
      },
      {
        id: "b2",
        code: "long_46",
        name: "Довгий 46 л",
        isActive: true,
        isService: false,
        box: { kind: "ice", capacityKg: "33.000", volumeL: 46 },
      },
      {
        id: "b3",
        code: "client_own",
        name: "Бокс клієнта",
        isActive: true,
        isService: true,
        box: { kind: "ice", capacityKg: null, volumeL: null },
      },
    ],
  },
  {
    kind: "order_sources",
    label: "Джерела замовлень",
    items: [
      { id: "s1", code: "site", name: "Сайт", isActive: true, isService: true },
      { id: "s2", code: "telegram", name: "Telegram", isActive: true, isService: true },
      { id: "s3", code: "phone", name: "Телефон", isActive: true, isService: false },
    ],
  },
  {
    kind: "client_statuses",
    label: "Статуси клієнтів",
    items: [
      { id: "c1", code: "active", name: "Активний", isActive: true, isService: true },
      { id: "c2", code: "warm", name: "Підігрітий", isActive: true, isService: false },
    ],
  },
  {
    kind: "client_applications",
    label: "Застосування клієнтів",
    items: [
      { id: "a1", code: "bar", name: "Бар", isActive: true, isService: false },
      { id: "a2", code: "logistics", name: "Логістика", isActive: true, isService: false },
    ],
  },
];

export default function DirectoriesPreview({
  kind,
  tabBase,
  action,
}: {
  kind: string | undefined;
  tabBase: string;
  action: (previous: FormState, formData: FormData) => Promise<FormState>;
}) {
  const active = (DIRECTORIES.find((d) => d.kind === kind)?.kind ?? "ice_types") as DirectoryKind;
  return (
    <DirectoriesContent
      directories={DIRECTORIES}
      activeKind={active}
      actions={{ add: action, update: action }}
      tabPrefix={`${tabBase}&tab=`}
    />
  );
}
