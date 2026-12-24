import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { minorUnits, SignatureError, type PaymentProvider } from "./types";

/**
 * Paddle Billing (merchant of record). Prices are not created in Paddle's catalog: each checkout is a
 * transaction with a non-catalog price taken from our admin, so prices stay in one place.
 * Checkout URLs need a "default payment link" set in Paddle (Checkout settings).
 * Docs checked 2026-12-24: Paddle-Signature "ts=…;h1=…", h1 = HMAC-SHA256(secret, `${ts}:${rawBody}`).
 */
const TOLERANCE_S = 5 * 60;

function apiBase() {
  return process.env.PADDLE_ENV === "production"
    ? "https://api.paddle.com"
    : "https://sandbox-api.paddle.com";
}

async function api<T>(path: string, init: { method: string; body?: unknown }): Promise<T> {
  const res = await fetch(`${apiBase()}${path}`, {
    method: init.method,
    headers: { Authorization: `Bearer ${process.env.PADDLE_API_KEY}`, "Content-Type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const json = (await res.json().catch(() => ({}))) as {
    data?: T;
    error?: { code?: string; detail?: string };
  };
  if (!res.ok || !json.data)
    throw new Error(`paddle ${path}: ${res.status} ${json.error?.code ?? ""} ${json.error?.detail ?? ""}`);
  return json.data;
}

/** Checks the Paddle-Signature header; any h1 may match (several during secret rotation). */
export function verifyPaddleSignature(
  rawBody: string,
  header: string | null,
  secret: string,
  now = Date.now(),
) {
  if (!header || !secret) throw new SignatureError();
  const parts = header.split(";").map((p) => p.trim().split("=") as [string, string]);
  const ts = parts.find(([k]) => k === "ts")?.[1];
  const sigs = parts.filter(([k]) => k === "h1").map(([, v]) => v);
  if (!ts || !sigs.length || !/^\d+$/.test(ts)) throw new SignatureError();
  if (Math.abs(now / 1000 - Number(ts)) > TOLERANCE_S) throw new SignatureError("stale_signature");
  const expected = createHmac("sha256", secret).update(`${ts}:${rawBody}`).digest();
  const ok = sigs.some((s) => {
    const got = Buffer.from(s, "hex");
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
  if (!ok) throw new SignatureError();
}

/** Signs like Paddle does (tests and local webhook simulation). */
export function signPaddle(rawBody: string, secret: string, ts = Math.floor(Date.now() / 1000)) {
  return `ts=${ts};h1=${createHmac("sha256", secret).update(`${ts}:${rawBody}`).digest("hex")}`;
}

interface PaddleTransaction {
  id: string;
  status: string;
  subscription_id: string | null;
  custom_data: Record<string, unknown> | null;
  currency_code: string;
  details?: { totals?: { grand_total?: string } };
  checkout?: { url: string | null } | null;
}

interface PaddleSubscription {
  id: string;
  status: string;
  custom_data: Record<string, unknown> | null;
  current_billing_period?: { ends_at: string } | null;
}

const price = (description: string, amount: number, currency: string, recurring: boolean) => ({
  description,
  name: description,
  unit_price: { amount: minorUnits(amount), currency_code: currency },
  product: { name: description, tax_category: "standard" },
  ...(recurring ? { billing_cycle: { interval: "month", frequency: 1 } } : {}),
});

export const paddle: PaymentProvider = {
  id: "paddle",
  configured: () => Boolean(process.env.PADDLE_API_KEY && process.env.PADDLE_WEBHOOK_SECRET),

  async checkout(input) {
    const txn = await api<PaddleTransaction>("/transactions", {
      method: "POST",
      body: {
        items: [
          { quantity: 1, price: price(input.description, input.amount, input.currency, input.recurring) },
        ],
        currency_code: input.currency,
        collection_mode: "automatic",
        custom_data: { paymentId: input.paymentId, organizationId: input.organizationId },
        checkout: { url: null },
      },
    });
    if (!txn.checkout?.url) throw new Error("paddle: no checkout url (set a default payment link)");
    const url = new URL(txn.checkout.url);
    url.searchParams.set("success_url", input.returnUrl);
    return { url: url.toString(), externalId: txn.id };
  },

  async parseWebhook(rawBody, headers) {
    verifyPaddleSignature(rawBody, headers.get("paddle-signature"), process.env.PADDLE_WEBHOOK_SECRET ?? "");
    const event = JSON.parse(rawBody) as { event_id: string; event_type: string; data: unknown };
    const type = event.event_type;
    if (type === "transaction.completed" || type === "transaction.payment_failed") {
      const t = event.data as PaddleTransaction;
      const total = t.details?.totals?.grand_total;
      return [
        {
          kind: type === "transaction.completed" ? "payment.paid" : "payment.failed",
          eventId: event.event_id,
          paymentId: typeof t.custom_data?.paymentId === "string" ? t.custom_data.paymentId : undefined,
          externalId: t.id,
          subscriptionId: t.subscription_id ?? undefined,
          amount: total ? Number(total) / 100 : undefined,
          currency: t.currency_code,
        },
      ];
    }
    if (type.startsWith("subscription.")) {
      const s = event.data as PaddleSubscription;
      return [
        {
          kind: s.status === "canceled" ? "subscription.canceled" : "subscription.updated",
          eventId: event.event_id,
          subscriptionId: s.id,
          organizationId:
            typeof s.custom_data?.organizationId === "string" ? s.custom_data.organizationId : undefined,
          status: s.status,
          periodEnd: s.current_billing_period ? new Date(s.current_billing_period.ends_at) : undefined,
        },
      ];
    }
    return [{ kind: "ignored", eventId: event.event_id, type }];
  },

  async cancelSubscription(subscriptionId) {
    await api(`/subscriptions/${subscriptionId}/cancel`, {
      method: "POST",
      body: { effective_from: "next_billing_period" },
    });
  },

  async changeSubscription(subscriptionId, input) {
    await api(`/subscriptions/${subscriptionId}`, {
      method: "PATCH",
      body: {
        items: [{ quantity: 1, price: price(input.description, input.amount, input.currency, true) }],
        proration_billing_mode: "do_not_bill",
      },
    });
  },
};
