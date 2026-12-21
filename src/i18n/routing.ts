import { defineRouting } from "next-intl/routing";
import { localeManifest } from "./generated/locales";

/** Locales come from messages/*.json (see scripts/generate-locales.mjs). */
export type Locale = (typeof localeManifest)[number]["code"];
export type LocaleInfo = (typeof localeManifest)[number];

export const locales = localeManifest.map((l) => l.code) as [Locale, ...Locale[]];

export const localeInfo = Object.fromEntries(localeManifest.map((l) => [l.code, l])) as Record<
  Locale,
  LocaleInfo
>;

export const routing = defineRouting({
  locales,
  // Used only when the browser language is not one of ours.
  defaultLocale: "en",
  localePrefix: "always",
});
