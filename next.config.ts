import type { NextConfig } from "next";

// Заголовки безпеки для всіх відповідей (D266): сторінки CRM не можна вбудувати в чужий сайт
// (захист від клікджекінгу), браузер не вгадує тип вмісту, адреса сторінки не йде на чужі сайти
// повністю. `Permissions-Policy` не задаємо навмисно: сканеру боксів потрібна камера.
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
];

const nextConfig: NextConfig = {
  // Імпорт файла виписки (B13): файл до 3 МБ плюс службові байти форми.
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  async redirects() {
    // Екрани «Готівка», «Прайс», «Журнал змін», «Експорт даних» і «Користувачі» самостійні, а не
    // частина «Ще». Старі закладки й посилання ведуть на нові адреси.
    return [
      ...["cash", "prices", "audit", "export", "users"].map((name) => ({
        source: `/more/${name}/:path*`,
        destination: `/${name}/:path*`,
        permanent: true,
      })),
      // Профіль живе на `/profile` (раніше `/more`).
      { source: "/more", destination: "/profile", permanent: true },
    ];
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      {
        // Service worker не кешуємо, щоб оновлення доходили до телефонів одразу, і дозволяємо
        // лише скрипти зі свого сайту.
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          {
            // Пізніше правило перекриває загальне, тож заборону вбудовування повторюємо тут.
            key: "Content-Security-Policy",
            value: "default-src 'self'; script-src 'self'; frame-ancestors 'none'",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
