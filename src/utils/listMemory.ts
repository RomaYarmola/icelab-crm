import { CLIENT_LIST_PARAMS } from "./clientListParams";
import { ORDER_LIST_PARAMS } from "./orderListParams";

/**
 * Списки, до яких веде «назад» з картки: замовлення й клієнти. Список пам'ятає свої пошук і
 * фільтри (D47, D56: вони живуть в адресі сторінки), а посилання «назад» на картці їх повертає,
 * а не відкриває список заново з «Сьогодні». Чисті функції; саме сховище в компонентах.
 */
export const REMEMBERED_LISTS = {
  orders: { base: "/orders", params: Object.values(ORDER_LIST_PARAMS) },
  clients: { base: "/clients", params: Object.values(CLIENT_LIST_PARAMS) },
} as const;

export type RememberedList = keyof typeof REMEMBERED_LISTS;

/**
 * Адреса списку за рядком запиту: лише параметри самого списку, у сталому порядку. Чужі параметри
 * (наприклад, службові мітки) не потрапляють, порожні пропускаються. Без параметрів це сам список.
 */
export function listHref(list: RememberedList, search: string): string {
  const { base, params } = REMEMBERED_LISTS[list];
  const source = new URLSearchParams(search);
  const kept = new URLSearchParams();
  for (const name of params) {
    const value = source.get(name);
    if (value) kept.set(name, value);
  }
  const text = kept.toString();
  return text ? `${base}?${text}` : base;
}
