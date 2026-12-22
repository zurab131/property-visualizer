import { expect, test } from "@playwright/test";
import { ownerWithWorkspace } from "./helpers";

test.skip(({ isMobile }) => isMobile, "creates accounts; runs once, on desktop");

test("design variants: price, charge, result, and the credit history", async ({ page }) => {
  await ownerWithWorkspace(page);
  // Welcome credits appear in the header.
  await expect(page.getByTestId("balance")).toHaveText("30 cr.");

  await page.getByLabel(/Project name/).fill("Saburtalo flat");
  await page.getByLabel("Type").selectOption("single");
  await page.getByRole("button", { name: "Add project" }).click();
  await page.getByLabel("Choose photos").setInputFiles("tests/fixtures/room-2.jpg");
  await expect(page.getByTestId("asset-grid").locator('[data-status="ready"]')).toHaveCount(1, {
    timeout: 60_000,
  });
  await page.getByRole("button", { name: "room-2.jpg" }).click();

  const panel = page.getByTestId("generate-panel");
  await panel.getByLabel("Style").selectOption("japandi");
  await panel.getByLabel("Variants").selectOption("2");
  await expect(panel.getByRole("button", { name: "Generate · 6 cr." })).toBeVisible();
  await panel.getByLabel("High resolution").check();
  await panel.getByRole("button", { name: "Generate · 10 cr." }).click();

  await expect(panel.getByTestId("job-list").locator('[data-status="done"]')).toHaveCount(1, {
    timeout: 60_000,
  });
  await expect(panel.getByTestId("result-grid").getByRole("button")).toHaveCount(2);
  await panel.getByTestId("result-grid").getByRole("button").first().click();
  await expect(page.getByTestId("canvas").locator("img")).toHaveAttribute(
    "src",
    /\/api\/jobs\/.+\/images\/1/,
  );
  await expect(page.getByTestId("balance")).toHaveText("20 cr.");

  await page.getByTestId("balance").click();
  await expect(page.getByTestId("billing-balance")).toHaveText("20 credits");
  const ledger = page.getByTestId("ledger");
  await expect(ledger).toContainText("Charged");
  await expect(ledger).toContainText("-10");
  await expect(ledger).toContainText("Welcome credits");
});
