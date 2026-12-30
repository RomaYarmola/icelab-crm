import Tag, { type TagVariant } from "../shared/chips/Tag";

/** Колір за назвою з довідника; новий тип льоду, якого тут немає, лишається блакитним. */
const VARIANTS: Record<string, TagVariant> = {
  "2мм": "ice2",
  "3мм": "ice3",
  "16мм": "ice16",
  "19мм": "ice19",
  блок: "iceBlock",
};

/** Мітка типу льоду на екрані цеху: у кожного розміру свій колір, щоб їх не сплутали (D459). */
export default function IceTypeTag({ name, size }: { name: string | null; size?: "md" | "sm" }) {
  if (!name) return null;
  return (
    <Tag variant={VARIANTS[name.toLowerCase().replace(/\s+/g, "")] ?? "blue"} size={size}>
      {name}
    </Tag>
  );
}
