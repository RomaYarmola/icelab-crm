import Tag from "../shared/chips/Tag";

/** 3 мм виділяємо, щоб цех не сплутав його з рештою розмірів (прохання замовника, D458). */
export const isFineIce = (name: string | null): boolean => /^3\s*мм$/i.test(name?.trim() ?? "");

/** Мітка типу льоду на екрані цеху: 3 мм темна, решта блакитна. */
export default function IceTypeTag({ name, size }: { name: string | null; size?: "md" | "sm" }) {
  if (!name) return null;
  return (
    <Tag variant={isFineIce(name) ? "navy" : "blue"} size={size}>
      {name}
    </Tag>
  );
}
