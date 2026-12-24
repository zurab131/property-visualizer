import "server-only";
import { createVerify } from "node:crypto";
import { SignatureError, type BillingEvent, type PaymentProvider } from "./types";

/**
 * Bank of Georgia online payments (api.bog.ge, Payments API v1): OAuth2 client credentials, an order
 * per payment, redirect to the bank's page, result by callback. Subscriptions are monthly charges of
 * the card saved on the first order (enabled by the bank on request), started by our worker.
 * The callback's Callback-Signature is SHA256withRSA over the raw body, checked with the bank's
 * public key (BOG_PUBLIC_KEY, PEM, from the bank's documentation).
 * Checked 2026-12-24 by search results only (api.bog.ge docs are not reachable from the dev session):
 * endpoint paths and status keys must be confirmed in the bank's test mode before going live.
 */
const TOKEN_URL = "https://oauth2.bog.ge/auth/realms/bog/protocol/openid-connect/token";
const API = process.env.BOG_API_URL ?? "https://api.bog.ge/payments/v1";

let cached: { token: string; until: number } | null = null;

async function token() {
  if (cached && cached.until > Date.now() + 30_000) return cached.token;
  const basic = Buffer.from(`${process.env.BOG_CLIENT_ID}:${process.env.BOG_CLIENT_SECRET}`).toString(
    "base64",
  );
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
  });
  if (!res.ok) throw new Error(`bog token: ${res.status}`);
  const json = (await res.json()) as { access_token: string; expires_in: number };
  cached = { token: json.access_token, until: Date.now() + json.expires_in * 1000 };
  return cached.token;
}

async function api<T>(path: string, method: string, body?: unknown, locale?: string): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${await token()}`,
      "Content-Type": "application/json",
      ...(locale ? { "Accept-Language": locale === "ka" ? "ka" : "en" } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`bog ${path}: ${res.status} ${text.slice(0, 200)}`);
  return (text ? JSON.parse(text) : {}) as T;
}

/** Verifies Callback-Signature (base64 SHA256withRSA of the raw body). */
export function verifyBogSignature(rawBody: string, signature: string | null, publicKeyPem: string) {
  if (!signature || !publicKeyPem) throw new SignatureError();
  let ok = false;
  try {
    ok = createVerify("RSA-SHA256")
      .update(rawBody)
      .verify(publicKeyPem.replace(/\\n/g, "\n"), signature, "base64");
  } catch {
    ok = false;
  }
  if (!ok) throw new SignatureError();
}

interface BogCallback {
  event: string;
  zoned_request_time?: string;
  body: {
    order_id: string;
    external_order_id?: string;
    parent_order_id?: string | null;
    order_status: { key: string; value?: string };
    purchase_units?: { request_amount?: string; transfer_amount?: string; currency_code?: string };
    reject_reason?: string | null;
  };
}

const failed = new Set(["rejected", "refunded", "refunded_partially", "blocked"]);

export const bog: PaymentProvider = {
  id: "bog",
  configured: () =>
    Boolean(process.env.BOG_CLIENT_ID && process.env.BOG_CLIENT_SECRET && process.env.BOG_PUBLIC_KEY),

  async checkout(input) {
    const callback = `${process.env.BETTER_AUTH_URL}/api/webhooks/bog`;
    const order = await api<{ id: string; _links: { redirect: { href: string } } }>(
      "/ecommerce/orders",
      "POST",
      {
        callback_url: callback,
        external_order_id: input.paymentId,
        purchase_units: {
          currency: input.currency,
          total_amount: input.amount,
          basket: [{ quantity: 1, unit_price: input.amount, product_id: input.description.slice(0, 50) }],
        },
        redirect_urls: { success: input.returnUrl, fail: input.returnUrl },
      },
      input.locale,
    );
    // Keep the card for monthly charges (recurring payments must be enabled by the bank).
    if (input.recurring) await api(`/orders/${order.id}/subscriptions`, "PUT");
    return { url: order._links.redirect.href, externalId: order.id };
  },

  async parseWebhook(rawBody, headers) {
    verifyBogSignature(rawBody, headers.get("callback-signature"), process.env.BOG_PUBLIC_KEY ?? "");
    const cb = JSON.parse(rawBody) as BogCallback;
    const status = cb.body.order_status.key;
    const eventId = `${cb.body.order_id}:${status}`;
    if (cb.event !== "order_payment") return [{ kind: "ignored", eventId, type: cb.event }];
    if (status !== "completed" && !failed.has(status)) return [{ kind: "ignored", eventId, type: status }];
    const units = cb.body.purchase_units;
    const event: BillingEvent = {
      kind: status === "completed" ? "payment.paid" : "payment.failed",
      eventId,
      paymentId: cb.body.external_order_id,
      externalId: cb.body.order_id,
      amount: units?.transfer_amount ? Number(units.transfer_amount) : undefined,
      currency: units?.currency_code,
      error: cb.body.reject_reason ?? (status === "completed" ? undefined : status),
    };
    return [event];
  },

  async chargeSaved({ parentId, paymentId, amount, currency, description }) {
    const order = await api<{ id: string }>(`/ecommerce/orders/${parentId}/subscribe`, "POST", {
      callback_url: `${process.env.BETTER_AUTH_URL}/api/webhooks/bog`,
      external_order_id: paymentId,
      purchase_units: {
        currency,
        total_amount: amount,
        basket: [{ quantity: 1, unit_price: amount, product_id: description.slice(0, 50) }],
      },
    });
    return { externalId: order.id };
  },
};
