import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js/min";

/** Validates and normalizes a phone number to E.164; local numbers are read in `country`. */
export function normalizePhone(raw: string, country?: string): string | null {
  const parsed = parsePhoneNumberFromString(raw.trim(), country as CountryCode | undefined);
  return parsed?.isValid() ? parsed.number : null;
}

/** International format for display ("+995 599 12 34 56"); unknown input is returned as typed. */
export function formatPhone(raw: string, country?: string) {
  const parsed = parsePhoneNumberFromString(raw.trim(), country as CountryCode | undefined);
  return parsed?.isValid() ? parsed.formatInternational() : raw;
}

export const telHref = (raw: string, country?: string) =>
  `tel:${normalizePhone(raw, country) ?? raw.replace(/[^\d+]/g, "")}`;
