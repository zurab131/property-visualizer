import { expect, test } from "@playwright/test";

/**
 * Right-to-left layout through the "ar-XB" pseudo-locale (English text, RTL direction).
 * It exists only in builds made with PSEUDO_LOCALES=1, as in CI.
 */
const enabled = process.env.PSEUDO_LOCALES === "1";
test.skip(!enabled, "build with PSEUDO_LOCALES=1 to run RTL checks");

for (const path of [
  "",
  "/sign-in",
  "/sign-up",
  "/legal/subprocessors",
  "/design/ma",
  "/design/lumen",
  "/design/atelier",
]) {
  test(`ar-XB${path || "/"} is right-to-left without horizontal overflow`, async ({ page }) => {
    await page.goto(`/ar-XB${path}`, { waitUntil: "networkidle" });
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });
}

test("before/after slider keeps left-to-right geometry in RTL", async ({ page }) => {
  await page.goto("/ar-XB/design/ma", { waitUntil: "networkidle" });
  await expect(
    page.getByRole("slider").first().locator("xpath=ancestor-or-self::*[@dir='ltr'][1]"),
  ).toHaveCount(1);
});
