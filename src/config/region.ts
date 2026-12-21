import type { CurrencyCode } from "./currencies";

/**
 * Deployment-level configuration. The global product and a future separate
 * Russian deployment run the same code with different config — never with
 * `if (region === ...)` checks in business logic.
 */
export interface RegionConfig {
  id: "global" | "ru";
  /** Enabled pricing currencies, first is the default for new organizations. */
  currencies: readonly CurrencyCode[];
  /** Social sign-in providers allowed in this deployment (still need credentials to activate). */
  socialProviders: readonly "google"[];
  /** Default country for new organizations. */
  defaultCountry: string;
  /** Third parties that process personal data (GDPR subprocessor list). */
  subprocessors: readonly { name: string; purpose: string; location: string }[];
}

const regions: Record<RegionConfig["id"], RegionConfig> = {
  global: {
    id: "global",
    currencies: ["USD", "EUR", "GEL", "PLN", "AED"],
    socialProviders: ["google"],
    defaultCountry: "GE",
    subprocessors: [
      { name: "Vercel Inc.", purpose: "hosting", location: "EU (Frankfurt) / US" },
      { name: "Neon Inc.", purpose: "database", location: "EU (Frankfurt)" },
      { name: "Cloudflare Inc.", purpose: "file storage, CDN", location: "EU / global CDN" },
      { name: "Railway Corp.", purpose: "background jobs", location: "EU" },
      { name: "Paddle.com Market Ltd", purpose: "payments (merchant of record)", location: "UK / EU" },
      { name: "Resend Inc.", purpose: "transactional email", location: "EU / US" },
      { name: "Google LLC", purpose: "sign-in with Google (optional), AI analysis", location: "EU / US" },
    ],
  },
  ru: {
    id: "ru",
    currencies: ["RUB"],
    socialProviders: [],
    defaultCountry: "RU",
    subprocessors: [],
  },
};

export function getRegion(id = process.env.DEPLOYMENT_REGION ?? "global"): RegionConfig {
  if (id !== "global" && id !== "ru") throw new Error(`Unknown DEPLOYMENT_REGION: ${id}`);
  return regions[id];
}
