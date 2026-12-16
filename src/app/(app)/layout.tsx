import AppShell from "@/components/shared/layout/AppShell";
import RouteModalProvider from "@/components/shared/modal/RouteModalProvider";
import { requireUser } from "@/server/auth";
import { getLocationFilter } from "@/server/location-filter";

/**
 * Усе, що доступне лише після входу, лежить у цій групі маршрутів і отримує оболонку
 * застосунку (шапка, меню). Сторінки входу і помилок стоять поза групою. Слот `modal` показує
 * сторінку у вікні поверх поточної (замовлення, бокс, нові записи; D320).
 */
export default async function AppLayout({
  children,
  modal,
}: {
  children: React.ReactNode;
  modal: React.ReactNode;
}) {
  const user = await requireUser();
  const locationFilter = await getLocationFilter();
  return (
    <AppShell user={user} locationFilter={locationFilter}>
      <RouteModalProvider>
        {children}
        {modal}
      </RouteModalProvider>
    </AppShell>
  );
}
