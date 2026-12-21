import { mkdtempSync, readFileSync, writeFileSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildManifest } from "../../scripts/generate-locales.mjs";
import { localeInfo, locales } from "@/i18n/routing";

describe("locale manifest", () => {
  it("adding a language is one file in messages/", () => {
    const dir = mkdtempSync(join(tmpdir(), "locales-"));
    cpSync("messages", dir, { recursive: true });
    const en = JSON.parse(readFileSync(join(dir, "en.json"), "utf8"));
    writeFileSync(
      join(dir, "pl.json"),
      JSON.stringify({ ...en, _meta: { name: "Polski", short: "Pol", dir: "ltr", order: 4 } }),
    );
    const source: string = buildManifest({ messagesDir: dir, outDir: join(dir, "out"), pseudo: false });
    expect(source).toContain('"code": "pl"');
    expect(source).toContain('"pl": () => import(');
  });

  it("an RTL catalog is marked rtl", () => {
    const dir = mkdtempSync(join(tmpdir(), "locales-"));
    cpSync("messages", dir, { recursive: true });
    const source: string = buildManifest({ messagesDir: dir, outDir: join(dir, "out"), pseudo: true });
    expect(source).toMatch(/"code": "ar-XB",\s+"name": "Pseudo RTL",\s+"short": "RTL",\s+"dir": "rtl"/);
  });

  it("rejects a catalog without _meta", () => {
    const dir = mkdtempSync(join(tmpdir(), "locales-"));
    writeFileSync(join(dir, "xx.json"), "{}");
    expect(() => buildManifest({ messagesDir: dir, outDir: dir, pseudo: false })).toThrow(/_meta/);
  });

  it("current manifest lists ka, ru, en with their direction", () => {
    expect(locales).toEqual(expect.arrayContaining(["ka", "ru", "en"]));
    expect(localeInfo.en.dir).toBe("ltr");
  });
});
