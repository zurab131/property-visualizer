import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { SignatureError, type PaymentProvider } from "./types";

/**
 * Test payments for development, CI and staging without merchant accounts: the "bank page" is ours
 * (/app/billing/mock-pay), and the result comes back as a signed webhook through the same pipeline
 * as real providers. Never enabled in production unless PAYMENTS_MOCK=1.
 */
const secret = () => `${process.env.BETTER_AUTH_SECRET ?? "dev"}:mock-payments`;

export function mockEnabled() {
  return (
    process.env.PAYMENTS_MOCK === "1" ||
    (process.env.NODE_ENV !== "production" && process.env.PAYMENTS_MOCK !== "0")
  );
}

export function signMock(rawBody: string) {
  return createHmac("sha256", secret()).update(rawBody).digest("hex");
}

export interface MockWebhook {
  id: string;
  status: "paid" | "failed";
  paymentId: string;
  externalId: string;
}

let counter = 0;

export const mock: PaymentProvider = {
  id: "mock",
  configured: mockEnabled,

  async checkout(input) {
    const url = `${process.env.BETTER_AUTH_URL ?? ""}/${input.locale}/app/billing/mock-pay?payment=${input.paymentId}&return=${encodeURIComponent(input.returnUrl)}`;
    return { url, externalId: `mock_${input.paymentId}` };
  },

  async parseWebhook(rawBody, headers) {
    if (!mockEnabled()) throw new SignatureError("disabled");
    const got = Buffer.from(headers.get("x-mock-signature") ?? "", "hex");
    const expected = Buffer.from(signMock(rawBody), "hex");
    if (got.length !== expected.length || !timingSafeEqual(got, expected)) throw new SignatureError();
    const w = JSON.parse(rawBody) as MockWebhook;
    return [
      {
        kind: w.status === "paid" ? "payment.paid" : "payment.failed",
        eventId: w.id,
        paymentId: w.paymentId,
        externalId: w.externalId,
        error: w.status === "failed" ? "declined" : undefined,
      },
    ];
  },

  // A saved "card" always works; the result arrives as a webhook the caller sends right away.
  async chargeSaved({ paymentId }) {
    return { externalId: `mock_${paymentId}_${Date.now()}_${++counter}` };
  },
};
