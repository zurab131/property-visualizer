import { describe, expect, it } from "vitest";
import { brand } from "@/config/brand";

describe("brand config", () => {
  it("keeps the neutral code identifier", () => {
    expect(brand.id).toBe("app");
  });

  it("defines valid hex colors", () => {
    for (const color of Object.values(brand.colors)) {
      expect(color).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });
});
