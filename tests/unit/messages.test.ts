import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const catalogs = Object.fromEntries(
  readdirSync("messages")
    .filter((f) => f.endsWith(".json"))
    .map((f) => [f.replace(/\.json$/, ""), JSON.parse(readFileSync(`messages/${f}`, "utf8")) as unknown]),
);
const codes = Object.keys(catalogs);

function flatten(obj: unknown, prefix = ""): Record<string, unknown> {
  if (typeof obj !== "object" || obj === null) return { [prefix]: obj };
  return Object.entries(obj).reduce<Record<string, unknown>>(
    (acc, [key, value]) => ({ ...acc, ...flatten(value, prefix ? `${prefix}.${key}` : key) }),
    {},
  );
}

const withoutMeta = (c: unknown) =>
  Object.fromEntries(Object.entries(flatten(c)).filter(([k]) => !k.startsWith("_meta.")));

describe("translation catalogs", () => {
  const reference = Object.keys(withoutMeta(catalogs.en)).sort();

  it("include the launch languages", () => {
    expect(codes).toEqual(expect.arrayContaining(["en", "ka", "ru"]));
  });

  it.each(codes)("%s has exactly the same keys as en", (code) => {
    expect(Object.keys(withoutMeta(catalogs[code])).sort()).toEqual(reference);
  });

  it.each(codes)("%s has no empty strings", (code) => {
    const empty = Object.entries(flatten(catalogs[code])).filter(
      ([, value]) => (typeof value !== "string" && typeof value !== "number") || String(value).trim() === "",
    );
    expect(empty).toEqual([]);
  });

  it("Georgian catalog is actually written in Georgian script", () => {
    expect(flatten(catalogs.ka)["demo.heroTitle"]).toMatch(/[\u10A0-\u10FF]/);
  });
});
