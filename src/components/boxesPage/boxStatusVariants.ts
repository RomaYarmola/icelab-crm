import type { BoxStatus } from "@/server/box-rules";
import type { TagVariant } from "../shared/chips/Tag";

/** Колір плашки статусу бокса (D318): на складі зелений, у клієнта синій, втрачений червоний. */
export const BOX_STATUS_VARIANTS: Record<BoxStatus, TagVariant> = {
  in_stock: "green",
  at_client: "blue",
  sold: "neutral",
  lost: "red",
  retired: "neutral",
};
