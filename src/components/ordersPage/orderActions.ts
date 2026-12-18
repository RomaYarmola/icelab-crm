import type { FormAction } from "../clientsPage/clientActions";

/** Дії картки замовлення. Збираються на сторінці з `app/(app)/orders/actions` (у каталозі `/ui-kit` це заглушки). */
export interface OrderCardActions {
  transition: FormAction;
  changePrice: FormAction;
  remove: FormAction;
  /** «Вказати спосіб оплати» (власник, замовлення з «Не вказано», D258). */
  setPaymentKind?: FormAction;
  /** Позначка застави (D365): власник і менеджер. */
  setDepositOutcome?: FormAction;
}
