import { describe, expect, it } from "vitest";
import { safeNext } from "@/lib/safe-next";

describe("safeNext", () => {
  it.each(["/en/app", "/ka/invite/abc?x=1"])("keeps same-site path %s", (path) => {
    expect(safeNext(path, "/fallback")).toBe(path);
  });
  it.each([null, "", "https://evil.test", "//evil.test", "/\\evil.test", "javascript:alert(1)"])(
    "rejects %s",
    (value) => {
      expect(safeNext(value, "/fallback")).toBe("/fallback");
    },
  );
});
