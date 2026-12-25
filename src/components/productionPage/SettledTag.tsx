import type { ProductionCard } from "@/server/production";
import Tag from "../shared/chips/Tag";

/** Мітка для видачі (D377): гроші вже є, лишилось віддати. Без сум; поки грошей немає, нічого. */
export default function SettledTag({
  settled,
  size,
}: {
  settled: ProductionCard["settled"];
  size?: "md" | "sm";
}) {
  if (!settled) return null;
  return settled === "full" ? (
    <Tag variant="green" size={size}>
      Гроші отримано
    </Tag>
  ) : (
    <Tag variant="amber" size={size}>
      Отримано частково
    </Tag>
  );
}
