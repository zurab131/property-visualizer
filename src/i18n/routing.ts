import { defineRouting } from "next-intl/routing";

export const locales = ["ka", "ru", "en"] as const;
export type Locale = (typeof locales)[number];

export const routing = defineRouting({
  locales,
  // Used only when the browser language is not one of ours.
  defaultLocale: "en",
  localePrefix: "always",
});
