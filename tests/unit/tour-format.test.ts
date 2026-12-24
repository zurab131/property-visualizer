import { describe, expect, it } from "vitest";
import { tourEntitlements } from "@/config/plans";
import { formatArea, formatMoney, isAreaUnit } from "@/lib/format";
import { formatPhone, normalizePhone, telHref } from "@/lib/phone";

describe("locale formats", () => {
  it("areas in m² or ft², with the reader's digits and separators", () => {
    expect(formatArea(54.25, "m2", "en")).toBe("54.3 m²");
    expect(formatArea(54.25, "m2", "ru")).toBe("54,3 m²");
    expect(formatArea(100, "ft2", "en")).toBe("1,076 ft²");
    expect(isAreaUnit("ft2")).toBe(true);
    expect(isAreaUnit("acre")).toBe(false);
  });

  it("money without cents for whole amounts, in the reader's locale", () => {
    expect(formatMoney(120000, "USD", "en")).toBe("$120,000");
    expect(formatMoney(18500.5, "USD", "en")).toBe("$18,500.50");
    expect(formatMoney(120000, "GEL", "ru").replace(/\s/g, " ")).toMatch(/^120 000 \S+$/);
  });

  it("phones: local numbers get the workspace country code; junk is refused", () => {
    expect(normalizePhone("599 12 34 56", "GE")).toBe("+995599123456");
    expect(normalizePhone("+995 577-00-11-22", "US")).toBe("+995577001122");
    expect(normalizePhone("8 (916) 123-45-67", "RU")).toBe("+79161234567");
    expect(normalizePhone("hello", "GE")).toBeNull();
    expect(normalizePhone("123", "GE")).toBeNull();
    expect(formatPhone("+995599123456", "GE")).toBe("+995 599 12 34 56");
    expect(telHref("+995599123456", "GE")).toBe("tel:+995599123456");
  });

  it("the trial shows a watermark and cannot be embedded; paid plans can", () => {
    expect(tourEntitlements("trial")).toMatchObject({ watermark: true, embed: false });
    expect(tourEntitlements("start")).toMatchObject({ watermark: false, embed: true });
    expect(tourEntitlements("unknown")).toMatchObject({ watermark: true, embed: false });
  });
});
