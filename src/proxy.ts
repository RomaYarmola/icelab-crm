import { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

/**
 * У Next.js 16 файл `middleware.ts` перейменовано на `proxy.ts`.
 * Тут лише оновлення сесії і швидка перевірка входу, без запитів до бази.
 */
export async function proxy(request: NextRequest) {
  return updateSession(withoutModalInterception(request));
}

/**
 * Сторінки поруч зі сторінками-вікнами (D320). Перехоплення `/orders/[id]` чи `/boxes/[code]` у
 * слот `modal` Next будує правилом `/orders/:id`, яке ловить і `/orders/drafts`. Без заголовка
 * `Next-Url` правило не спрацьовує, тож ці сторінки відкриваються звичайно. `new` обробляє саме
 * вікно (`@modal/(.)orders/[id]`), бо нове замовлення теж у вікні.
 */
const NOT_INTERCEPTED =
  /^\/(?:orders\/(?:drafts|schedules)|boxes\/(?:debts|returns|stock|scan))\/?$/;

function withoutModalInterception(request: NextRequest): NextRequest {
  if (!request.headers.has("next-url") || !NOT_INTERCEPTED.test(request.nextUrl.pathname)) {
    return request;
  }
  const headers = new Headers(request.headers);
  headers.delete("next-url");
  return new NextRequest(request, { headers });
}

export const config = {
  // Усе, крім службових файлів Next.js, зображень і файлів застосунку (PWA): маніфест, service
  // worker і сторінка «Немає зв'язку» браузер просить без входу, їм не можна переходити на /login.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|sw.js|offline.html|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
