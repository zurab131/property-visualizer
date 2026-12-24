/**
 * What each plan allows on public tours. Sprint 8 (subscriptions) will decide the plan; until then
 * every organization is on "trial" unless set otherwise (SPEC §2: trial has a watermark, no embedding).
 */
export const planKeys = ["trial", "start", "pro", "business"] as const;
export type PlanKey = (typeof planKeys)[number];

export interface TourEntitlements {
  /** "Made with …" mark over the 3D and renders */
  watermark: boolean;
  /** The tour may be shown inside an iframe on another site */
  embed: boolean;
  /** The developer's logo and name instead of ours */
  branding: boolean;
}

const table: Record<PlanKey, TourEntitlements> = {
  trial: { watermark: true, embed: false, branding: false },
  start: { watermark: false, embed: true, branding: false },
  pro: { watermark: false, embed: true, branding: true },
  business: { watermark: false, embed: true, branding: true },
};

export function tourEntitlements(plan: string): TourEntitlements {
  return table[(planKeys as readonly string[]).includes(plan) ? (plan as PlanKey) : "trial"];
}
