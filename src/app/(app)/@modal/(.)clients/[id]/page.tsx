import ClientPage from "@/app/(app)/clients/[id]/page";
import RouteModal from "@/components/shared/modal/RouteModal";
import { requirePageUser } from "@/server/page-access";

/**
 * Картка клієнта вікном поверх списку (D321), як у прототипі: вкладки перемикаються в ньому ж
 * (`?tab=` не змінює адресу сторінки). Напряму за адресою це звичайна сторінка. `/clients/new` має
 * власне вікно, а `/clients/[id]/merge` глибше й сюди не потрапляє.
 */
export default async function ClientModal(props: Parameters<typeof ClientPage>[0]) {
  // Доступ до розділу перевіряє його layout, а вікно стоїть поза ним.
  await requirePageUser("clients");
  return (
    <RouteModal title="Клієнт" size="wide">
      <ClientPage {...props} />
    </RouteModal>
  );
}
