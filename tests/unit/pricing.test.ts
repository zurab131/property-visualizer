import { describe, expect, it } from "vitest";
import { renovationPrice } from "@/config/generation";

const table = [
  { option: "base", credits: 3, version: 1 },
  { option: "hd", credits: 2, version: 1 },
];

describe("renovation price follows the price table", () => {
  it.each([
    [1, false, 3],
    [4, false, 12],
    [1, true, 5],
    [4, true, 20],
  ])("%i variant(s), hd=%s → %i credits", (variants, hd, credits) => {
    expect(renovationPrice(table, { variants, hd, furniture: false })).toEqual({ credits, version: 1 });
  });

  it("changes when the table changes, without code changes", () => {
    const v2 = [{ option: "base", credits: 4, version: 2 }];
    expect(renovationPrice(v2, { variants: 2, hd: true, furniture: false })).toEqual({
      credits: 8,
      version: 2,
    });
  });

  it("refuses to price without a base row", () => {
    expect(() => renovationPrice([], { variants: 1, hd: false, furniture: false })).toThrow();
  });
});
