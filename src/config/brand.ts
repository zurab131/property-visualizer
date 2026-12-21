/**
 * Single source of truth for product branding.
 * The product name is not final: change `name`, `logoText` and `colors` here
 * and the whole app follows. Code-level identifier stays `app`.
 */
export const brand = {
  id: "app",
  /** Placeholder display name ("kari" = "door" in Georgian). Not final. */
  name: "Kari",
  logoText: "kari",
  /** Accent colors used across the product UI (design direction A "Ma"). */
  colors: {
    accent: "#3d5a4c",
    accentForeground: "#ffffff",
  },
  contactEmail: "hello@example.com",
} as const;

export type Brand = typeof brand;
