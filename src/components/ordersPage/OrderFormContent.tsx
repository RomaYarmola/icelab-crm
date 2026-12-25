import type { EditPolicy } from "@/server/order-rules";
import type { EditProduceContext } from "@/server/orders";
import BackLink from "../shared/links/BackLink";
import ListBackLink from "../shared/links/ListBackLink";
import Notification from "../shared/notification/Notification";
import SectionTitle from "../shared/titles/SectionTitle";
import OrderForm from "./OrderForm";
import type {
  OrderFormActions,
  OrderFormOptions,
  OrderFormValues,
  PickedClient,
} from "./orderFormTypes";

interface OrderFormContentProps {
  mode: "create" | "edit";
  /** Номер замовлення (для заголовка зміни). */
  orderNumber?: number | null;
  orderId?: string;
  options: OrderFormOptions;
  defaults: OrderFormValues;
  initialClient: PickedClient | null;
  /** Для чернетки з «Новим клієнтом»: форма нового клієнта, заповнена з заявки (D294). */
  newClientHref?: string;
  /** Повідомлення над формою (наприклад, після створення клієнта з чернетки). */
  notice?: string;
  /** Відділення Нової Пошти, яке бот вибрав за заявкою (D403). */
  draftWarehouse?: { warehouseRef: string; text: string } | null;
  policy?: EditPolicy;
  currentPrice?: string | null;
  /** Для зміни: записані ціни інших видів льоду (D269). */
  currentIcePrices?: Record<string, string>;
  /** Для зміни: що знати про записане «виготовити». */
  produce?: EditProduceContext;
  /** Найраніша дата нового замовлення для цієї ролі (ТЗ 6.3). */
  minDate?: string;
  canSeeInternal: boolean;
  /** Ціни й суми: старший локації їх не бачить (D44). */
  canSeeMoney: boolean;
  actions: OrderFormActions;
}

/** Екран «Нове замовлення» або «Змінити замовлення»: назад, заголовок і форма. */
export default function OrderFormContent({
  mode,
  orderNumber,
  orderId,
  notice,
  ...rest
}: OrderFormContentProps) {
  const isCreate = mode === "create";
  return (
    <div className="flex max-w-xl flex-col gap-6">
      {isCreate ? (
        <ListBackLink list="orders">Замовлення</ListBackLink>
      ) : (
        <BackLink href={`/orders/${orderId}`}>Замовлення</BackLink>
      )}
      <SectionTitle>
        {isCreate ? "Нове замовлення" : `Змінити замовлення № ${orderNumber ?? "—"}`}
      </SectionTitle>
      {notice ? <Notification variant="success">{notice}</Notification> : null}
      <OrderForm
        mode={mode}
        orderId={orderId}
        submitLabel={isCreate ? "Створити замовлення" : "Зберегти зміни"}
        {...rest}
      />
    </div>
  );
}
