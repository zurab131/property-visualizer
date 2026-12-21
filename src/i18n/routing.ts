import { defineRouting } from "next-intl/routing";

export const locales = ["ka", "ru", "en"] as const;
export type Locale = (typeof locales)[number];

/** Script direction per locale. RTL languages (e.g. Arabic) get "rtl". */
export const localeDirection: Record<Locale, "ltr" | "rtl"> = { ka: "ltr", ru: "ltr", en: "ltr" };

export const routing = defineRouting({
  locales,
  // Used only when the browser language is not one of ours.
  defaultLocale: "en",
  localePrefix: "always",
});
