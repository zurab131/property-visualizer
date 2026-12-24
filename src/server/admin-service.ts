import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { limitKeys } from "@/config/plans";
import { recordAudit } from "@/server/audit";
import { isProviderId } from "@/server/billing/providers";
import { recordEntry } from "@/server/credits";
import { db } from "@/server/db";

// --- reports -------------------------------------------------------------------------------------

export interface DayRow {
  day: string;
  revenueUsd: number;
  aiCostUsd: number;
  marginUsd: number;
  creditsSold: number;
  creditsSpent: number;
  jobs: number;
  payments: number;
}

/** Per UTC day: money in (USD at the admin's rates), AI cost, margin, credits sold and spent. */
export async function dailyReport(days = 30): Promise<DayRow[]> {
  const since = new Date(Date.now() - (days - 1) * 86_400_000);
  since.setUTCHours(0, 0, 0, 0);
  const [revenue, cost, ledger, jobs] = await Promise.all([
    db.$queryRaw<{ day: Date; usd: string; n: bigint }[]>`
      SELECT date_trunc('day', "paidAt") AS day, SUM("amountUsd")::text AS usd, COUNT(*) AS n
      FROM "payment" WHERE "status" = 'paid' AND "paidAt" >= ${since} GROUP BY 1`,
    db.$queryRaw<{ day: Date; usd: string }[]>`
      SELECT date_trunc('day', "createdAt") AS day, SUM("costUsd")::text AS usd
      FROM "ai_usage" WHERE "createdAt" >= ${since} GROUP BY 1`,
    db.$queryRaw<{ day: Date; sold: bigint; spent: bigint }[]>`
      SELECT date_trunc('day', "createdAt") AS day,
        COALESCE(SUM(CASE WHEN "type" = 'purchase' THEN "amount" END), 0) AS sold,
        COALESCE(SUM(CASE WHEN "type" = 'charge' THEN -"amount" WHEN "type" = 'refund' THEN -"amount" END), 0) AS spent
      FROM "credit_ledger_entry" WHERE "createdAt" >= ${since} GROUP BY 1`,
    db.$queryRaw<{ day: Date; n: bigint }[]>`
      SELECT date_trunc('day', "createdAt") AS day, COUNT(*) AS n
      FROM "generation_job" WHERE "createdAt" >= ${since} GROUP BY 1`,
  ]);
  const key = (d: Date) => d.toISOString().slice(0, 10);
  const rows: DayRow[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(since.getTime() + i * 86_400_000);
    const k = key(d);
    const r = revenue.find((x) => key(x.day) === k);
    const c = cost.find((x) => key(x.day) === k);
    const l = ledger.find((x) => key(x.day) === k);
    const revenueUsd = Number(r?.usd ?? 0);
    const aiCostUsd = Number(c?.usd ?? 0);
    rows.push({
      day: k,
      revenueUsd,
      aiCostUsd,
      marginUsd: Math.round((revenueUsd - aiCostUsd) * 100) / 100,
      creditsSold: Number(l?.sold ?? 0),
      creditsSpent: Number(l?.spent ?? 0),
      jobs: Number(jobs.find((x) => key(x.day) === k)?.n ?? 0),
      payments: Number(r?.n ?? 0),
    });
  }
  return rows;
}

export async function listOrganizations(q?: string) {
  return db.organization.findMany({
    where: q
      ? {
          OR: [
            { name: { contains: q, mode: "insensitive" } },
            { slug: { contains: q, mode: "insensitive" } },
          ],
        }
      : undefined,
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      id: true,
      name: true,
      country: true,
      plan: true,
      creditBalance: true,
      billingCurrency: true,
      contractUntil: true,
      createdAt: true,
      _count: { select: { members: true, projects: true } },
    },
  });
}

export async function organizationDetail(id: string) {
  return db.organization.findUnique({
    where: { id },
    include: {
      members: { include: { user: { select: { name: true, email: true } } } },
      subscription: { include: { plan: true } },
      invoices: { orderBy: { createdAt: "desc" }, take: 50 },
      payments: { orderBy: { createdAt: "desc" }, take: 50 },
      creditEntries: { orderBy: { createdAt: "desc" }, take: 30 },
      generationJobs: { orderBy: { createdAt: "desc" }, take: 20 },
    },
  });
}

export async function recentJobs(status?: string) {
  return db.generationJob.findMany({
    where: status ? { status } : undefined,
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { organization: { select: { id: true, name: true } } },
  });
}

// --- changes (each one audited) ------------------------------------------------------------------

const adjustInput = z.object({
  amount: z
    .number()
    .int()
    .refine((v) => v !== 0)
    .refine((v) => Math.abs(v) <= 1_000_000),
  note: z.string().trim().min(1).max(200),
});

/** Manual credits: a contract grant (+) or a correction (−). Never below zero. */
export async function adjustCredits(organizationId: string, input: unknown, adminId: string) {
  const { amount, note } = adjustInput.parse(input);
  const result = await recordEntry({
    organizationId,
    type: amount > 0 ? "grant" : "adjust",
    amount,
    note,
    createdById: adminId,
    idempotencyKey: `admin:${randomUUID()}`,
  });
  await recordAudit({ organizationId, userId: adminId, action: "credits.adjust", meta: { amount, note } });
  return result;
}

const orgPlanInput = z.object({
  plan: z.string().min(1).max(40),
  contractUntil: z.date().nullable(),
  limits: z.object(
    Object.fromEntries(limitKeys.map((k) => [k, z.number().int().min(0).max(1_000_000).nullable()])),
  ),
});

/** Plan, contract term and limit overrides of an organization (enterprise contracts). */
export async function setOrganizationPlan(organizationId: string, input: unknown, adminId: string) {
  const data = orgPlanInput.parse(input);
  if (!(await db.billingPlan.findUnique({ where: { key: data.plan } }))) throw new z.ZodError([]);
  const limits = Object.fromEntries(Object.entries(data.limits).filter(([, v]) => v !== null));
  await db.organization.update({
    where: { id: organizationId },
    data: {
      plan: data.plan,
      contractUntil: data.contractUntil,
      limits: Object.keys(limits).length ? limits : undefined,
    },
  });
  if (!Object.keys(limits).length)
    await db.$executeRaw`UPDATE "organization" SET "limits" = NULL WHERE "id" = ${organizationId}`;
  await recordAudit({
    organizationId,
    userId: adminId,
    action: "plan.set",
    target: data.plan,
    meta: { limits, contractUntil: data.contractUntil?.toISOString() ?? null },
  });
}

const money = z.number().min(0).max(10_000_000);
const prices = z.record(z.string().regex(/^[A-Z]{3}$/), money.nullable());

const planInput = z.object({
  key: z.string().regex(/^[a-z0-9-]{2,40}$/),
  name: z.record(z.string(), z.string().trim().max(60)),
  monthlyCredits: z.number().int().min(0).max(1_000_000),
  publishedTours: z.number().int().min(0).max(1_000_000),
  seats: z.number().int().min(1).max(10_000),
  watermark: z.boolean(),
  embed: z.boolean(),
  branding: z.boolean(),
  public: z.boolean(),
  active: z.boolean(),
  position: z.number().int().min(0).max(1000),
  prices,
});

async function savePrices(
  owner: { planId: string } | { packId: string },
  values: Record<string, number | null>,
) {
  for (const [currency, amount] of Object.entries(values)) {
    const where =
      "planId" in owner
        ? { planId_currency: { planId: owner.planId, currency } }
        : { packId_currency: { packId: owner.packId, currency } };
    if (amount === null) await db.price.deleteMany({ where: { ...owner, currency } });
    else
      await db.price.upsert({
        where: where as never,
        create: { ...owner, currency, amount },
        update: { amount },
      });
  }
}

export async function savePlan(input: unknown, adminId: string) {
  const { prices: values, key, ...data } = planInput.parse(input);
  const name = Object.fromEntries(Object.entries(data.name).filter(([, v]) => v));
  const plan = await db.billingPlan.upsert({
    where: { key },
    create: { key, ...data, name },
    update: { ...data, name },
  });
  await savePrices({ planId: plan.id }, values);
  await recordAudit({ userId: adminId, action: "plan.save", target: key });
  return plan;
}

const packInput = z.object({
  key: z.string().regex(/^[a-z0-9-]{2,40}$/),
  credits: z.number().int().min(1).max(1_000_000),
  active: z.boolean(),
  position: z.number().int().min(0).max(1000),
  prices,
});

export async function savePack(input: unknown, adminId: string) {
  const { prices: values, key, ...data } = packInput.parse(input);
  const pack = await db.creditPack.upsert({ where: { key }, create: { key, ...data }, update: data });
  await savePrices({ packId: pack.id }, values);
  await recordAudit({ userId: adminId, action: "pack.save", target: key });
  return pack;
}

const ruleInput = z.object({
  country: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .nullable(),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .nullable(),
  provider: z.string().refine(isProviderId),
  priority: z.number().int().min(0).max(10_000),
});

export async function addPaymentRule(input: unknown, adminId: string) {
  const rule = await db.paymentRule.create({ data: ruleInput.parse(input) });
  await recordAudit({ userId: adminId, action: "payment_rule.add", target: rule.id });
}

export async function deletePaymentRule(id: string, adminId: string) {
  await db.paymentRule.delete({ where: { id } });
  await recordAudit({ userId: adminId, action: "payment_rule.delete", target: id });
}

/** Current price list per operation (latest version of each). */
export async function operationPrices() {
  const rows = await db.operationPricing.findMany({
    where: { active: true },
    orderBy: [{ operation: "asc" }, { version: "desc" }],
  });
  const latest = new Map<string, number>();
  for (const r of rows) if (!latest.has(r.operation)) latest.set(r.operation, r.version);
  return rows.filter((r) => r.version === latest.get(r.operation));
}

/** New prices of an operation = a new version; running and past jobs keep the version they paid. */
export async function setOperationPrices(operation: string, values: Record<string, number>, adminId: string) {
  const parsed = z
    .record(z.string().regex(/^[a-z_]{2,30}$/), z.number().int().min(0).max(100_000))
    .parse(values);
  const current = await db.operationPricing.findFirst({ where: { operation }, orderBy: { version: "desc" } });
  if (!current) throw new z.ZodError([]);
  const version = current.version + 1;
  await db.operationPricing.createMany({
    data: Object.entries(parsed).map(([option, credits]) => ({ operation, option, credits, version })),
  });
  await recordAudit({
    userId: adminId,
    action: "pricing.set",
    target: operation,
    meta: { version, ...parsed },
  });
  return version;
}
