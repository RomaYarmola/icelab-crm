import localFont from "next/font/local";

/**
 * Шрифт бренду e-Ukraine (D309), файли з сайту icelab.com.ua лежать поруч. Підключаємо локально,
 * без CDN, тож PWA працює офлайн. Змінна `--font-e-ukraine` потрапляє в токен `--font-brand`
 * (globals.css), а компоненти пишуть лише `font-brand`.
 */
export const eUkraine = localFont({
  src: [
    { path: "./e-ukraine-400.woff2", weight: "400", style: "normal" },
    { path: "./e-ukraine-500.woff2", weight: "500 600", style: "normal" },
    { path: "./e-ukraine-700.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-e-ukraine",
  display: "swap",
});
