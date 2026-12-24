/** What a plan allows on public tours. The values live in BillingPlan (edited in the admin). */
export interface TourEntitlements {
  /** "Made with …" mark over the 3D and renders */
  watermark: boolean;
  /** The tour may be shown inside an iframe on another site */
  embed: boolean;
  /** The developer's logo and name instead of ours */
  branding: boolean;
}

/** Safe fallback when an organization points at a plan that no longer exists: the trial's rules. */
export const fallbackEntitlements: TourEntitlements = { watermark: true, embed: false, branding: false };

/** The numeric limits of a plan; an organization's admin overrides take precedence. */
export interface PlanLimits {
  publishedTours: number;
  seats: number;
  monthlyCredits: number;
}

export const limitKeys = [
  "publishedTours",
  "seats",
  "monthlyCredits",
] as const satisfies readonly (keyof PlanLimits)[];
