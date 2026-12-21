import type { ProductionCard } from "@/server/production";
import Tag from "../shared/chips/Tag";

/** Мітка для видачі (D377): гроші вже є, лишилось віддати. Без сум; поки грошей немає, нічого. */
export default function SettledTag({ settled }: { settled: ProductionCard["settled"] }) {
  if (!settled) return null;
  return settled === "full" ? (
    <Tag variant="green">Гроші отримано</Tag>
  ) : (
    <Tag variant="amber">Отримано частково</Tag>
  );
}
