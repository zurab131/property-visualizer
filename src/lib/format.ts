export type AreaUnit = "m2" | "ft2";
const FT2_PER_M2 = 10.763910417;

export const isAreaUnit = (value: unknown): value is AreaUnit => value === "m2" || value === "ft2";

/** Area stored in m², shown in the organization's unit with the reader's number format. */
export function formatArea(m2: number, unit: AreaUnit, locale: string) {
  const value = unit === "ft2" ? m2 * FT2_PER_M2 : m2;
  const digits = unit === "ft2" ? 0 : 1;
  const n = new Intl.NumberFormat(locale, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
  return `${n} ${unit === "ft2" ? "ft²" : "m²"}`;
}

/** A price in its currency, formatted for the reader's locale (no cents for round sums). */
export function formatMoney(amount: number, currency: string, locale: string) {
  const whole = Number.isInteger(amount);
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}
