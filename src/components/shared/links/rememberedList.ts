import { listHref, type RememberedList, REMEMBERED_LISTS } from "@/utils/listMemory";

const storageKey = (list: RememberedList) => `icelab.list.${list}`;

/**
 * Пошук і фільтри списку в сховищі вкладки (`sessionStorage`): лише поки відкрито застосунок. Новий
 * вхід, наприклад із посилання з Telegram, починає список заново. Якщо сховище недоступне
 * (приватний режим), нічого не стається: «назад» просто веде на звичайний список.
 */
export function rememberList(list: RememberedList, search: string): void {
  try {
    window.sessionStorage.setItem(storageKey(list), search);
  } catch {
    // сховище недоступне
  }
}

/** Адреса списку, яку запам'ятали; без неї або без сховища це сам список. */
export function rememberedListHref(list: RememberedList): string {
  try {
    const search = window.sessionStorage.getItem(storageKey(list));
    // Через `listHref` проходить і прочитане: у адресу потрапляють лише параметри списку.
    if (search) return listHref(list, search);
  } catch {
    // сховище недоступне
  }
  return REMEMBERED_LISTS[list].base;
}
