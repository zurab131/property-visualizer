/** Payment providers behind one interface (SPEC §3): several at once, chosen by country and currency. */
export const providerIds = ["paddle", "bog", "mock"] as const;
export type ProviderId = (typeof providerIds)[number];

export interface CheckoutInput {
  /** Our Payment id, sent to the provider and returned in its webhooks */
  paymentId: string;
  organizationId: string;
  description: string;
  /** Major units, e.g. 39.00 */
  amount: number;
  currency: string;
  /** Monthly subscription: the provider keeps the card / renews */
  recurring: boolean;
  email: string;
  locale: string;
  /** Where the buyer comes back to after paying (or giving up) */
  returnUrl: string;
}

export interface CheckoutResult {
  url: string;
  /** Provider's id of the transaction/order, if known before payment */
  externalId?: string;
}

/** What a verified webhook means for us, in provider-neutral terms. */
export type BillingEvent =
  | {
      kind: "payment.paid" | "payment.failed";
      /** Dedup key of this delivery's meaning (provider id + status), stored in WebhookEvent */
      eventId: string;
      /** Our Payment id when the provider echoes it (custom data / external order id) */
      paymentId?: string;
      /** Provider's transaction/order id */
      externalId: string;
      /** Provider's subscription id, for payments of a subscription */
      subscriptionId?: string;
      amount?: number;
      currency?: string;
      error?: string;
    }
  | {
      kind: "subscription.updated" | "subscription.canceled";
      eventId: string;
      subscriptionId: string;
      organizationId?: string;
      status?: string;
      periodEnd?: Date;
    }
  | { kind: "ignored"; eventId: string; type: string };

export class SignatureError extends Error {
  constructor(reason = "invalid_signature") {
    super(reason);
  }
}

export interface PaymentProvider {
  id: ProviderId;
  /** Has the credentials it needs */
  configured(): boolean;
  checkout(input: CheckoutInput): Promise<CheckoutResult>;
  /** Verifies the signature over the raw body and translates the delivery. Throws SignatureError. */
  parseWebhook(rawBody: string, headers: Headers): Promise<BillingEvent[]>;
  /**
   * Charges the card saved with an earlier recurring checkout (banks without their own subscriptions).
   * The result arrives by webhook; returns the provider's id of the new charge.
   */
  chargeSaved?(input: {
    parentId: string;
    paymentId: string;
    amount: number;
    currency: string;
    description: string;
  }): Promise<{ externalId: string }>;
  /** Stops renewals on the provider's side (providers that renew by themselves). */
  cancelSubscription?(subscriptionId: string): Promise<void>;
  /** Changes the monthly price of an existing subscription from the next period. */
  changeSubscription?(
    subscriptionId: string,
    input: { description: string; amount: number; currency: string },
  ): Promise<void>;
}

/** Amount in minor units as a string (Paddle and banks take cents). */
export const minorUnits = (amount: number) => String(Math.round(amount * 100));
