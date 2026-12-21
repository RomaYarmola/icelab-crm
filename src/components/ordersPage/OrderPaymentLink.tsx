"use client";

import { useState } from "react";
import type { OrderPaymentLinkResult } from "@/app/(app)/orders/payment-link-actions";
import type { OrderPaymentLinkView } from "@/server/payment-links";
import { copyWhenReady } from "@/utils/copyText";
import { buildOrderPaymentMessage } from "@/utils/debtMessage";
import { formatMoney } from "@/utils/formatNumber";
import { parseDecimal } from "@/utils/orderMath";
import MainButton from "../shared/buttons/MainButton";
import Card from "../shared/cards/Card";
import Notification from "../shared/notification/Notification";
import Text from "../shared/texts/Text";
import SectionTitle from "../shared/titles/SectionTitle";

interface OrderPaymentLinkProps {
  orderId: string;
  payment: OrderPaymentLinkView;
  action: (orderId: string) => Promise<OrderPaymentLinkResult>;
}

type Target = "link" | "message";

/**
 * Блок «Оплата» в картці замовлення (D375): посилання на оплату чи готове повідомлення одним
 * натисканням, одразу після створення замовлення. Посилання створюється при першому копіюванні.
 */
export default function OrderPaymentLink({ orderId, payment, action }: OrderPaymentLinkProps) {
  const [url, setUrl] = useState(payment.url);
  const [pending, setPending] = useState<Target | null>(null);
  const [copied, setCopied] = useState<Target | null>(null);
  const [error, setError] = useState<string | null>(null);

  const copy = async (target: Target) => {
    setPending(target);
    setCopied(null);
    setError(null);
    const request: Promise<OrderPaymentLinkResult> = url
      ? Promise.resolve({ url })
      : action(orderId).catch(() => ({
          error: "Немає зв'язку. Перевірте інтернет і повторіть.",
        }));
    const isCopied = await copyWhenReady(
      request.then((result) => {
        if ("error" in result) throw new Error(result.error);
        return target === "link"
          ? result.url
          : buildOrderPaymentMessage({ ...payment, url: result.url });
      }),
    );
    const result = await request;
    if ("error" in result) {
      setError(result.error);
    } else {
      setUrl(result.url);
      if (isCopied) setCopied(target);
      else setError("Не вдалося скопіювати. Натисніть ще раз або виділіть посилання нижче.");
    }
    setPending(null);
  };

  return (
    <section aria-labelledby="order-payment-link" className="flex flex-col gap-3">
      <SectionTitle id="order-payment-link">Оплата</SectionTitle>
      <Card className="flex flex-col gap-3">
        <Text className="font-semibold">
          До сплати {formatMoney(parseDecimal(payment.remaining))}
        </Text>
        <div className="flex flex-col gap-2 sm:flex-row">
          <MainButton
            type="button"
            variant="outline"
            onClick={() => copy("link")}
            isLoading={pending === "link"}
            loadingText="Готуємо…"
            disabled={pending !== null}
          >
            {copied === "link" ? "Скопійовано" : "Скопіювати посилання"}
          </MainButton>
          <MainButton
            type="button"
            variant="outline"
            onClick={() => copy("message")}
            isLoading={pending === "message"}
            loadingText="Готуємо…"
            disabled={pending !== null}
          >
            {copied === "message" ? "Скопійовано" : "Скопіювати повідомлення"}
          </MainButton>
        </div>
        {error ? <Notification variant="error">{error}</Notification> : null}
        {url ? (
          <Text variant="muted" className="break-all select-all">
            {url}
          </Text>
        ) : null}
      </Card>
    </section>
  );
}
