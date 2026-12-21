import { describe, expect, it } from "vitest";
import { locales } from "@/i18n/routing";
import en from "../../messages/en.json";
import ka from "../../messages/ka.json";
import ru from "../../messages/ru.json";

const catalogs: Record<string, unknown> = { en, ka, ru };

function flatten(obj: unknown, prefix = ""): Record<string, unknown> {
  if (typeof obj !== "object" || obj === null) return { [prefix]: obj };
  return Object.entries(obj).reduce<Record<string, unknown>>(
    (acc, [key, value]) => ({ ...acc, ...flatten(value, prefix ? `${prefix}.${key}` : key) }),
    {},
  );
}

describe("translation catalogs", () => {
  const reference = Object.keys(flatten(en)).sort();

  it("exist for every configured locale", () => {
    expect(Object.keys(catalogs).sort()).toEqual([...locales].sort());
  });

  it.each(locales)("%s has exactly the same keys as en", (locale) => {
    expect(Object.keys(flatten(catalogs[locale])).sort()).toEqual(reference);
  });

  it.each(locales)("%s has no empty strings", (locale) => {
    const empty = Object.entries(flatten(catalogs[locale])).filter(
      ([, value]) => typeof value !== "string" || value.trim() === "",
    );
    expect(empty).toEqual([]);
  });

  it("Georgian catalog is actually written in Georgian script", () => {
    expect(flatten(ka)["home.title"]).toMatch(/[\u10A0-\u10FF]/);
  });
});
