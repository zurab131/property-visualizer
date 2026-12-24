import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { getRegion } from "@/config/region";
import { routing, type Locale } from "@/i18n/routing";
import { recordAudit } from "@/server/audit";
import { recordEntry } from "@/server/credits";
import { db } from "@/server/db";
import { sendMail } from "@/server/mail";
import { buildMail, resolveMailLocale } from "@/server/mail/templates";
import { assertCan, type OrgContext } from "@/server/org-context";
import { orgPlan } from "./plans";
import { getProvider, isProviderId } from "./providers";
import { mock, signMock, type MockWebhook } from "./providers/mock";
import { SignatureError, type BillingEvent, type PaymentProvider, type ProviderId } from "./providers/types";
import { toUsd } from "./settings";

type Tx = Prisma.TransactionClient;

export class BillingError extends Error {
  constructor(
    public readonly code:
      | "not_found"
      | "no_price"
      | "unavailable"
      | "provider_error"
      | "no_subscription"
      | "same_plan"
      | "invalid_currency",
  ) {
    super(code);
  }
}

const DAY = 86_400_000;
/** Days a lapsed bank subscription keeps its plan while the reminder invoice waits */
const GRACE_DAYS = 7;

export function addMonths(date: Date, months: number) {
  const d = new Date(date);
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + months);
  // 31 Jan + 1 month → 28/29 Feb, not 3 Mar
  if (d.getUTCDate() < day) d.setUTCDate(0);
  return d;
}

const localized = (name: unknown, locale: string) => {
  const n = (name ?? {}) as Record<string, string>;
  return n[locale] ?? n.en ?? Object.values(n)[0] ?? "";
};

// --- provider choice -----------------------------------------------------------------------------

/**
 * The provider for a customer: the first admin rule matching country and currency (empty = any).
 * A provider without credentials is skipped; in development the test provider stands in.
 */
export async function resolveProvider(country: string, currency: string): Promise<PaymentProvider> {
  const rules = await db.paymentRule.findMany({ orderBy: [{ priority: "asc" }, { id: "asc" }] });
  for (const r of rules) {
    if (r.country && r.country !== country) continue;
    if (r.currency && r.currency !== currency) continue;
    if (!isProviderId(r.provider)) continue;
    const p = getProvider(r.provider);
    if (p.configured()) return p;
  }
  if (mock.configured()) return mock;
  throw new BillingError("unavailable");
}

// --- catalog -------------------------------------------------------------------------------------

/** Plans and packs with prices in one currency (what the customer sees). */
export async function billingCatalog(currency: string, locale: string) {
  const [plans, packs] = await Promise.all([
    db.billingPlan.findMany({
      where: { active: true },
      orderBy: { position: "asc" },
      include: { prices: { where: { currency } } },
    }),
    db.creditPack.findMany({
      where: { active: true },
      orderBy: { position: "asc" },
      include: { prices: { where: { currency } } },
    }),
  ]);
  return {
    plans: plans.map((p) => ({
      id: p.id,
      key: p.key,
      name: localized(p.name, locale),
      public: p.public,
      monthlyCredits: p.monthlyCredits,
      publishedTours: p.publishedTours,
      seats: p.seats,
      watermark: p.watermark,
      embed: p.embed,
      branding: p.branding,
      price: p.prices[0] ? Number(p.prices[0].amount) : null,
    })),
    packs: packs.map((p) => ({
      id: p.id,
      key: p.key,
      credits: p.credits,
      price: p.prices[0] ? Number(p.prices[0].amount) : null,
    })),
  };
}

/** Currencies the customer may choose: enabled in the region and with at least one price. */
export async function billingCurrencies() {
  const used = await db.price.findMany({ distinct: ["currency"], select: { currency: true } });
  const have = new Set(used.map((u) => u.currency));
  return getRegion().currencies.filter((c) => have.has(c));
}

// --- the customer's side -------------------------------------------------------------------------

const checkoutInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("pack"), packId: z.string().max(40) }),
  z.object({ kind: z.literal("plan"), planKey: z.string().max(40) }),
  z.object({ kind: z.literal("invoice"), invoiceId: z.string().max(40) }),
]);

export function billingRepo(ctx: OrgContext) {
  const scope = { organizationId: ctx.organizationId };
  const org = () =>
    db.organization.findUniqueOrThrow({
      where: { id: ctx.organizationId },
      select: { id: true, name: true, country: true, billingCurrency: true, plan: true, contractUntil: true },
    });

  return {
    async overview() {
      assertCan(ctx, "billing", "read");
      const [o, plan, subscription, payments, invoices] = await Promise.all([
        org(),
        orgPlan(ctx.organizationId),
        db.subscription.findUnique({ where: scope, include: { plan: true } }),
        db.payment.findMany({ where: scope, orderBy: { createdAt: "desc" }, take: 30 }),
        db.invoice.findMany({ where: scope, orderBy: { createdAt: "desc" }, take: 30 }),
      ]);
      return { org: o, plan, subscription, payments, invoices };
    },

    async setCurrency(currency: string) {
      assertCan(ctx, "billing", "manage");
      const active = await db.subscription.findFirst({
        where: { ...scope, status: { in: ["active", "past_due"] } },
      });
      if (active || !(await billingCurrencies()).includes(currency as never))
        throw new BillingError("invalid_currency");
      await db.organization.update({
        where: { id: ctx.organizationId },
        data: { billingCurrency: currency },
      });
    },

    /** Starts a payment and returns the provider's page to send the customer to. */
    async checkout(input: unknown, { origin, locale }: { origin: string; locale: string }) {
      assertCan(ctx, "billing", "manage");
      const data = checkoutInput.parse(input);
      const o = await org();
      const user = await db.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { email: true } });
      const returnUrl = `${origin}/${locale}/app/billing?paid=1`;

      let description: string;
      let amount: number;
      let currency = o.billingCurrency;
      let credits = 0;
      let kind: "pack" | "subscription" | "invoice";
      let extra: { packId?: string; planId?: string; invoiceId?: string } = {};
      let recurring = false;

      if (data.kind === "pack") {
        const pack = await db.creditPack.findFirst({
          where: { id: data.packId, active: true },
          include: { prices: { where: { currency } } },
        });
        if (!pack) throw new BillingError("not_found");
        if (!pack.prices[0]) throw new BillingError("no_price");
        kind = "pack";
        credits = pack.credits;
        amount = Number(pack.prices[0].amount);
        description = `${pack.credits} credits`;
        extra = { packId: pack.id };
      } else if (data.kind === "plan") {
        const plan = await db.billingPlan.findFirst({
          where: { key: data.planKey, active: true, public: true },
          include: { prices: { where: { currency } } },
        });
        if (!plan) throw new BillingError("not_found");
        if (!plan.prices[0]) throw new BillingError("no_price");
        amount = Number(plan.prices[0].amount);
        description = `${localized(plan.name, "en")} plan, monthly`;
        const current = await db.subscription.findUnique({ where: scope });
        if (current && ["active", "past_due"].includes(current.status)) {
          // Already subscribed: switch the plan now, the new price applies from the next period.
          if (current.planId === plan.id && !current.cancelAtPeriodEnd) throw new BillingError("same_plan");
          const provider = getProvider(current.provider as ProviderId);
          if (current.externalId && provider.changeSubscription)
            await provider
              .changeSubscription(current.externalId, { description, amount, currency: current.currency })
              .catch((e) => {
                console.error(e);
                throw new BillingError("provider_error");
              });
          await db.$transaction([
            db.subscription.update({
              where: { id: current.id },
              data: { planId: plan.id, amount, cancelAtPeriodEnd: false },
            }),
            db.organization.update({ where: { id: ctx.organizationId }, data: { plan: plan.key } }),
          ]);
          await recordAudit({
            ...scope,
            userId: ctx.userId,
            action: "subscription.change",
            target: plan.key,
          });
          return { url: returnUrl };
        }
        kind = "subscription";
        credits = plan.monthlyCredits;
        recurring = true;
        extra = { planId: plan.id };
      } else {
        const invoice = await db.invoice.findFirst({
          where: { ...scope, id: data.invoiceId, status: "open" },
        });
        if (!invoice) throw new BillingError("not_found");
        kind = "invoice";
        amount = Number(invoice.amount);
        currency = invoice.currency;
        description = `Invoice ${invoice.number}`;
        extra = { invoiceId: invoice.id };
      }

      const provider = await resolveProvider(o.country, currency);
      const payment = await db.payment.create({
        data: {
          ...scope,
          provider: provider.id,
          kind,
          credits,
          amount,
          currency,
          createdById: ctx.userId,
          ...extra,
        },
      });
      if (kind === "subscription") {
        const plan = extra.planId!;
        await db.subscription.upsert({
          where: scope,
          create: { ...scope, planId: plan, provider: provider.id, currency, amount, status: "pending" },
          update: {
            planId: plan,
            provider: provider.id,
            currency,
            amount,
            status: "pending",
            externalId: null,
            cancelAtPeriodEnd: false,
          },
        });
      }
      let result;
      try {
        result = await provider.checkout({
          paymentId: payment.id,
          organizationId: ctx.organizationId,
          description,
          amount,
          currency,
          recurring,
          email: user.email,
          locale,
          returnUrl,
        });
      } catch (error) {
        console.error(error);
        await db.payment.update({ where: { id: payment.id }, data: { status: "failed", error: "checkout" } });
        throw new BillingError("provider_error");
      }
      if (result.externalId)
        await db.payment.update({ where: { id: payment.id }, data: { externalId: result.externalId } });
      await recordAudit({
        ...scope,
        userId: ctx.userId,
        action: "payment.start",
        target: payment.id,
        meta: { kind, provider: provider.id },
      });
      return { url: result.url, paymentId: payment.id };
    },

    /** Stops the subscription at the end of the paid period. */
    async cancel() {
      assertCan(ctx, "billing", "manage");
      const sub = await db.subscription.findUnique({ where: scope });
      if (!sub || !["active", "past_due"].includes(sub.status)) throw new BillingError("no_subscription");
      const provider = getProvider(sub.provider as ProviderId);
      if (sub.externalId && provider.cancelSubscription)
        await provider.cancelSubscription(sub.externalId).catch((e) => {
          console.error(e);
          throw new BillingError("provider_error");
        });
      await db.subscription.update({ where: { id: sub.id }, data: { cancelAtPeriodEnd: true } });
      await recordAudit({ ...scope, userId: ctx.userId, action: "subscription.cancel" });
    },

    /** The payment the customer just came back from (the mock bank page needs it). */
    async payment(id: string) {
      assertCan(ctx, "billing", "manage");
      return db.payment.findFirst({ where: { ...scope, id } });
    },
  };
}

// --- webhooks ------------------------------------------------------------------------------------

function isUniqueViolation(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

/**
 * Verifies and applies a provider's webhook. Each event is applied once: its id is stored in the same
 * transaction as its effects, and credits use the payment's idempotency key as a second guard.
 */
export async function handleWebhook(providerId: ProviderId, rawBody: string, headers: Headers) {
  const provider = getProvider(providerId);
  const events = await provider.parseWebhook(rawBody, headers); // throws SignatureError
  let applied = 0;
  let duplicates = 0;
  for (const event of events) {
    try {
      await db.$transaction(async (tx) => {
        await tx.webhookEvent.create({
          data: {
            provider: providerId,
            eventId: event.eventId,
            type: event.kind === "ignored" ? event.type : event.kind,
          },
        });
        await applyEvent(tx, providerId, event);
      });
      applied++;
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      duplicates++;
    }
  }
  return { applied, duplicates };
}

async function findPayment(tx: Tx, provider: ProviderId, event: { paymentId?: string; externalId: string }) {
  if (event.paymentId) {
    const p = await tx.payment.findFirst({ where: { id: event.paymentId, provider } });
    if (p) return p;
  }
  return tx.payment.findFirst({ where: { provider, externalId: event.externalId } });
}

type PaymentEvent = Extract<BillingEvent, { kind: "payment.paid" | "payment.failed" }>;

async function applyEvent(tx: Tx, provider: ProviderId, received: BillingEvent) {
  if (received.kind === "ignored") return;
  if (received.kind === "subscription.updated" || received.kind === "subscription.canceled")
    return applySubscriptionEvent(tx, provider, received);
  const event = received as PaymentEvent;

  let payment = await findPayment(tx, provider, event);
  // A provider's own renewal (Paddle): a new transaction of a known subscription.
  const isRenewal =
    payment &&
    payment.status === "paid" &&
    payment.externalId !== event.externalId &&
    (payment.kind === "subscription" || payment.kind === "renewal");
  if ((!payment || isRenewal) && (event.subscriptionId || isRenewal)) {
    const sub = event.subscriptionId
      ? await tx.subscription.findFirst({
          where: { provider, externalId: event.subscriptionId },
          include: { plan: true },
        })
      : await tx.subscription.findUnique({
          where: { organizationId: payment!.organizationId },
          include: { plan: true },
        });
    if (!sub) return;
    payment = await tx.payment.create({
      data: {
        organizationId: sub.organizationId,
        provider,
        externalId: event.externalId,
        kind: "renewal",
        planId: sub.planId,
        credits: sub.plan.monthlyCredits,
        amount: event.amount ?? sub.amount,
        currency: event.currency ?? sub.currency,
      },
    });
  }
  if (!payment) {
    console.warn(`webhook ${provider}: unknown payment`, event.externalId);
    return;
  }
  if (payment.status === "paid") return;

  if (event.kind === "payment.failed") {
    await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: "failed",
        error: event.error ?? "declined",
        externalId: payment.externalId ?? event.externalId,
      },
    });
    if (payment.kind === "renewal")
      await tx.subscription.updateMany({
        where: { organizationId: payment.organizationId },
        data: { status: "past_due" },
      });
    return;
  }

  const paidAt = new Date();
  await tx.payment.update({
    where: { id: payment.id },
    data: {
      status: "paid",
      paidAt,
      externalId: payment.externalId ?? event.externalId,
      amountUsd: await toUsd(Number(payment.amount), payment.currency),
      error: null,
    },
  });
  if (payment.credits > 0)
    await recordEntry(
      {
        organizationId: payment.organizationId,
        type: "purchase",
        amount: payment.credits,
        paymentId: payment.id,
        idempotencyKey: `payment:${payment.id}`,
        note: payment.kind,
        createdById: payment.createdById ?? undefined,
      },
      tx,
    );

  if (payment.kind === "subscription" || payment.kind === "renewal") {
    const sub = await tx.subscription.findUnique({
      where: { organizationId: payment.organizationId },
      include: { plan: true },
    });
    if (sub) {
      const from = sub.currentPeriodEnd && sub.currentPeriodEnd > paidAt ? sub.currentPeriodEnd : paidAt;
      await tx.subscription.update({
        where: { id: sub.id },
        data: {
          status: "active",
          // Paddle sends its subscription id; a bank's first order is the parent of later card charges.
          externalId:
            sub.externalId ??
            event.subscriptionId ??
            (payment.kind === "subscription" ? (payment.externalId ?? event.externalId) : null),
          currentPeriodEnd: addMonths(from, 1),
        },
      });
      await tx.organization.update({ where: { id: payment.organizationId }, data: { plan: sub.plan.key } });
    }
  }
  if (payment.kind === "invoice" && payment.invoiceId) await markInvoicePaid(tx, payment.invoiceId, null);
  await tx.auditLog.create({
    data: {
      organizationId: payment.organizationId,
      action: "payment.paid",
      target: payment.id,
      meta: { provider, credits: payment.credits },
    },
  });
}

async function applySubscriptionEvent(
  tx: Tx,
  provider: ProviderId,
  event: Extract<BillingEvent, { kind: "subscription.updated" | "subscription.canceled" }>,
) {
  let sub = await tx.subscription.findFirst({ where: { provider, externalId: event.subscriptionId } });
  if (!sub && event.organizationId) {
    sub = await tx.subscription.findFirst({ where: { organizationId: event.organizationId, provider } });
    if (sub)
      await tx.subscription.update({ where: { id: sub.id }, data: { externalId: event.subscriptionId } });
  }
  if (!sub) return;
  if (event.kind === "subscription.canceled") {
    await tx.subscription.update({ where: { id: sub.id }, data: { status: "canceled" } });
    await downgrade(tx, sub.organizationId);
    return;
  }
  const status =
    event.status === "past_due" || event.status === "paused"
      ? "past_due"
      : event.status === "active" || event.status === "trialing"
        ? "active"
        : undefined;
  await tx.subscription.update({
    where: { id: sub.id },
    data: {
      ...(status && sub.status !== "pending" ? { status } : {}),
      ...(event.periodEnd ? { currentPeriodEnd: event.periodEnd } : {}),
    },
  });
}

/** Back to the trial, unless a contract still runs. */
async function downgrade(tx: Tx, organizationId: string) {
  const org = await tx.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { contractUntil: true },
  });
  if (org.contractUntil && org.contractUntil > new Date()) return;
  await tx.organization.update({
    where: { id: organizationId },
    data: { plan: "trial", contractUntil: null },
  });
}

// --- invoices ------------------------------------------------------------------------------------

const invoiceNumber = () =>
  `INV-${new Date().getUTCFullYear()}-${randomBytes(3).toString("hex").toUpperCase()}`;

export const invoiceInput = z.object({
  description: z.string().trim().min(1).max(200),
  amount: z.number().positive().max(10_000_000),
  currency: z.string().regex(/^[A-Z]{3}$/),
  credits: z.number().int().min(0).max(10_000_000).default(0),
  planKey: z.string().max(40).nullish(),
  months: z.number().int().min(1).max(60).nullish(),
  dueDays: z.number().int().min(1).max(120).default(14),
});

/** A bill to an organization (contract or renewal reminder), emailed to its owners. */
export async function createInvoice(organizationId: string, input: unknown, createdById: string | null) {
  const data = invoiceInput.parse(input);
  if (data.planKey && !(await db.billingPlan.findUnique({ where: { key: data.planKey } })))
    throw new BillingError("not_found");
  const invoice = await db.invoice.create({
    data: {
      organizationId,
      number: invoiceNumber(),
      description: data.description,
      amount: data.amount,
      currency: data.currency,
      credits: data.credits,
      planKey: data.planKey ?? null,
      months: data.planKey ? (data.months ?? 1) : null,
      dueAt: new Date(Date.now() + data.dueDays * DAY),
      createdById,
    },
  });
  await mailInvoice(invoice.id);
  return invoice;
}

async function mailInvoice(invoiceId: string) {
  const invoice = await db.invoice.findUniqueOrThrow({
    where: { id: invoiceId },
    include: {
      organization: {
        select: {
          name: true,
          defaultLocale: true,
          members: { where: { role: "owner" }, include: { user: { select: { email: true } } } },
        },
      },
    },
  });
  const locale: Locale = resolveMailLocale(invoice.organization.defaultLocale ?? routing.defaultLocale);
  const amount = new Intl.NumberFormat(locale, { style: "currency", currency: invoice.currency }).format(
    Number(invoice.amount),
  );
  const due = new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(invoice.dueAt);
  const url = `${process.env.BETTER_AUTH_URL ?? ""}/${locale}/app/billing`;
  for (const m of invoice.organization.members) {
    try {
      await sendMail(
        await buildMail("invoice", {
          to: m.user.email,
          locale,
          url,
          values: {
            number: invoice.number,
            amount,
            due,
            organization: invoice.organization.name,
            description: invoice.description,
          },
        }),
      );
    } catch (error) {
      console.error("invoice mail failed", error);
    }
  }
}

/** Marks an invoice paid (bank transfer confirmed by an admin, or paid online) and applies it. */
async function markInvoicePaid(tx: Tx, invoiceId: string, confirmedById: string | null) {
  const invoice = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
  if (invoice.status !== "open") return invoice;
  const now = new Date();
  const updated = await tx.invoice.update({
    where: { id: invoice.id },
    data: { status: "paid", paidAt: now, confirmedById },
  });
  if (invoice.credits > 0)
    await recordEntry(
      {
        organizationId: invoice.organizationId,
        type: "purchase",
        amount: invoice.credits,
        idempotencyKey: `invoice:${invoice.id}`,
        note: `invoice ${invoice.number}`,
        createdById: confirmedById ?? undefined,
      },
      tx,
    );
  if (invoice.planKey) {
    const months = invoice.months ?? 1;
    const sub = await tx.subscription.findUnique({
      where: { organizationId: invoice.organizationId },
      include: { plan: true },
    });
    if (sub && sub.plan.key === invoice.planKey && ["active", "past_due"].includes(sub.status)) {
      // A renewal reminder paid: the subscription runs on.
      const from = sub.currentPeriodEnd && sub.currentPeriodEnd > now ? sub.currentPeriodEnd : now;
      await tx.subscription.update({
        where: { id: sub.id },
        data: { status: "active", currentPeriodEnd: addMonths(from, months) },
      });
    } else {
      const org = await tx.organization.findUniqueOrThrow({
        where: { id: invoice.organizationId },
        select: { contractUntil: true },
      });
      const from = org.contractUntil && org.contractUntil > now ? org.contractUntil : now;
      await tx.organization.update({
        where: { id: invoice.organizationId },
        data: { contractUntil: addMonths(from, months) },
      });
    }
    await tx.organization.update({ where: { id: invoice.organizationId }, data: { plan: invoice.planKey } });
  }
  return updated;
}

/** Admin: the money of an invoice arrived (bank transfer). */
export async function confirmInvoice(invoiceId: string, adminUserId: string) {
  const invoice = await db.$transaction(async (tx) => {
    const paid = await markInvoicePaid(tx, invoiceId, adminUserId);
    await tx.payment
      .create({
        data: {
          organizationId: paid.organizationId,
          provider: "manual",
          externalId: `invoice:${paid.id}`,
          kind: "invoice",
          invoiceId: paid.id,
          credits: 0, // credits come from the invoice itself
          amount: paid.amount,
          currency: paid.currency,
          amountUsd: await toUsd(Number(paid.amount), paid.currency),
          status: "paid",
          paidAt: paid.paidAt ?? new Date(),
          createdById: adminUserId,
        },
      })
      .catch((e) => {
        if (!isUniqueViolation(e)) throw e;
      });
    return paid;
  });
  await recordAudit({
    organizationId: invoice.organizationId,
    userId: adminUserId,
    action: "invoice.confirm",
    target: invoice.number,
  });
  return invoice;
}

export async function voidInvoice(invoiceId: string, adminUserId: string) {
  const invoice = await db.invoice.update({
    where: { id: invoiceId, status: "open" },
    data: { status: "void" },
  });
  await recordAudit({
    organizationId: invoice.organizationId,
    userId: adminUserId,
    action: "invoice.void",
    target: invoice.number,
  });
}

// --- renewals (worker, daily) --------------------------------------------------------------------

/** Delivers the test provider's result the way a bank would (signed webhook, same pipeline). */
export async function deliverMockWebhook(
  payment: { id: string; externalId: string | null },
  status: "paid" | "failed",
) {
  const body: MockWebhook = {
    id: `${payment.externalId ?? payment.id}:${status}`,
    status,
    paymentId: payment.id,
    externalId: payment.externalId ?? `mock_${payment.id}`,
  };
  const raw = JSON.stringify(body);
  return handleWebhook("mock", raw, new Headers({ "x-mock-signature": signMock(raw) }));
}

/**
 * Bank subscriptions renew here (Paddle renews by itself): charge the saved card; if that is not
 * possible or fails, send an invoice with a payment link and keep the plan for a grace period.
 * Also ends cancelled subscriptions and expired contracts.
 */
export async function runRenewals(now = new Date(), only?: string[]) {
  const due = await db.subscription.findMany({
    where: {
      ...(only ? { organizationId: { in: only } } : {}),
      status: { in: ["active", "past_due"] },
      provider: { not: "paddle" },
      currentPeriodEnd: { lte: now },
    },
    include: { plan: { include: { prices: true } } },
  });
  let charged = 0;
  let invoiced = 0;
  let ended = 0;
  for (const sub of due) {
    if (sub.cancelAtPeriodEnd || sub.currentPeriodEnd! < new Date(now.getTime() - GRACE_DAYS * DAY)) {
      await db.$transaction(async (tx) => {
        await tx.subscription.update({ where: { id: sub.id }, data: { status: "canceled" } });
        await downgrade(tx, sub.organizationId);
      });
      ended++;
      continue;
    }
    if (sub.lastRenewalAt && sub.lastRenewalAt > new Date(now.getTime() - 20 * 3_600_000)) continue;
    await db.subscription.update({ where: { id: sub.id }, data: { lastRenewalAt: now } });
    const amount = Number(sub.plan.prices.find((p) => p.currency === sub.currency)?.amount ?? sub.amount);
    const description = `${localized(sub.plan.name, "en")} plan, monthly`;
    const provider = getProvider(sub.provider as ProviderId);
    if (sub.status === "active" && sub.externalId && provider.chargeSaved) {
      const payment = await db.payment.create({
        data: {
          organizationId: sub.organizationId,
          provider: provider.id,
          kind: "renewal",
          planId: sub.planId,
          credits: sub.plan.monthlyCredits,
          amount,
          currency: sub.currency,
        },
      });
      try {
        const { externalId } = await provider.chargeSaved({
          parentId: sub.externalId,
          paymentId: payment.id,
          amount,
          currency: sub.currency,
          description,
        });
        await db.payment.update({ where: { id: payment.id }, data: { externalId } });
        if (provider.id === "mock") await deliverMockWebhook({ id: payment.id, externalId }, "paid");
        charged++;
        continue;
      } catch (error) {
        console.error("renewal charge failed", error);
        await db.payment.update({ where: { id: payment.id }, data: { status: "failed", error: "charge" } });
      }
    }
    // No saved card or the charge failed: a reminder invoice, paid online from the billing page.
    const open = await db.invoice.findFirst({
      where: { organizationId: sub.organizationId, status: "open", planKey: sub.plan.key },
    });
    if (!open)
      await createInvoice(
        sub.organizationId,
        {
          description,
          amount,
          currency: sub.currency,
          credits: sub.plan.monthlyCredits,
          planKey: sub.plan.key,
          months: 1,
          dueDays: GRACE_DAYS,
        },
        null,
      );
    await db.subscription.update({ where: { id: sub.id }, data: { status: "past_due" } });
    invoiced++;
  }

  const expired = await db.organization.findMany({
    where: { contractUntil: { lt: now }, ...(only ? { id: { in: only } } : {}) },
    select: { id: true },
  });
  for (const o of expired) {
    const active = await db.subscription.findFirst({
      where: { organizationId: o.id, status: { in: ["active", "past_due"] } },
    });
    await db.organization.update({
      where: { id: o.id },
      data: active ? { contractUntil: null } : { contractUntil: null, plan: "trial" },
    });
    ended++;
  }
  return { charged, invoiced, ended };
}

export { SignatureError };
