"use server";

import { getDb } from "@/db/client";
import { requireUser } from "@/server/auth";
import { reportError } from "@/server/error-log";
import { ValidationError } from "@/server/errors";
import { UNEXPECTED_ERROR_MESSAGE } from "@/server/form-state";
import { ForbiddenError } from "@/server/guards";
import { createOrderPaymentLink } from "@/server/payment-links";

export type OrderPaymentLinkResult = { url: string } | { error: string };

/** Посилання на оплату замовлення для копіювання (D375). Права й суму перевіряє сервер. */
export async function orderPaymentLinkAction(orderId: string): Promise<OrderPaymentLinkResult> {
  const actor = await requireUser();
  try {
    return { url: await createOrderPaymentLink(getDb(), actor, orderId) };
  } catch (error) {
    if (error instanceof ValidationError || error instanceof ForbiddenError) {
      return { error: error.message };
    }
    await reportError({ source: "form_action", error });
    return { error: UNEXPECTED_ERROR_MESSAGE };
  }
}
