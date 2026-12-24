import "server-only";
import { fallbackEntitlements, limitKeys, type PlanLimits, type TourEntitlements } from "@/config/plans";
import { db } from "@/server/db";

export type OrgPlan = TourEntitlements &
  PlanLimits & {
    key: string;
    name: Record<string, string>;
  };

/** Limit overrides an admin set on the organization ({ seats: 12, … }); anything else is ignored. */
export function parseLimits(value: unknown): Partial<PlanLimits> {
  if (!value || typeof value !== "object") return {};
  const out: Partial<PlanLimits> = {};
  for (const k of limitKeys) {
    const v = (value as Record<string, unknown>)[k];
    if (typeof v === "number" && Number.isInteger(v) && v >= 0) out[k] = v;
  }
  return out;
}

/** The organization's plan with its limits (plan values, then the admin's overrides). */
export async function orgPlan(organizationId: string): Promise<OrgPlan> {
  const org = await db.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { plan: true, limits: true },
  });
  const plan =
    (await db.billingPlan.findUnique({ where: { key: org.plan } })) ??
    (await db.billingPlan.findUnique({ where: { key: "trial" } }));
  const base = plan
    ? {
        key: plan.key,
        name: plan.name as Record<string, string>,
        watermark: plan.watermark,
        embed: plan.embed,
        branding: plan.branding,
        publishedTours: plan.publishedTours,
        seats: plan.seats,
        monthlyCredits: plan.monthlyCredits,
      }
    : { key: "trial", name: {}, ...fallbackEntitlements, publishedTours: 1, seats: 3, monthlyCredits: 0 };
  return { ...base, ...parseLimits(org.limits) };
}

export async function tourEntitlements(organizationId: string): Promise<TourEntitlements> {
  const { watermark, embed, branding } = await orgPlan(organizationId);
  return { watermark, embed, branding };
}

/** Members plus pending invitations, the number checked against the plan's seats. */
export async function seatsUsed(organizationId: string) {
  const [members, invitations] = await Promise.all([
    db.member.count({ where: { organizationId } }),
    db.invitation.count({ where: { organizationId, status: "pending", expiresAt: { gt: new Date() } } }),
  ]);
  return members + invitations;
}
