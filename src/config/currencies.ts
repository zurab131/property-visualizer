/** Currencies the platform can price in. Region config decides which are enabled. */
export const currencies = {
  GEL: { minorUnits: 2 },
  USD: { minorUnits: 2 },
  EUR: { minorUnits: 2 },
  PLN: { minorUnits: 2 },
  AED: { minorUnits: 2 },
  RUB: { minorUnits: 2 },
} as const;

export type CurrencyCode = keyof typeof currencies;

export function isCurrencyCode(value: string): value is CurrencyCode {
  return Object.hasOwn(currencies, value);
}
