import { expect, test } from "@playwright/test";
import { ownerWithWorkspace } from "./helpers";

test.skip(({ isMobile }) => isMobile, "creates accounts; runs once, on desktop");

test("virtual renovation: hints, price, charge, before/after, download, credit history", async ({ page }) => {
  await ownerWithWorkspace(page);
  // Welcome credits appear in the header.
  await expect(page.getByTestId("balance")).toHaveText("30 cr.");

  await page.getByLabel(/Project name/).fill("Saburtalo flat");
  await page.getByLabel("Type").selectOption("single");
  await page.getByRole("button", { name: "Add project" }).click();
  // A small, dark photo: the analysis warns before anyone pays.
  await page.getByLabel("Choose photos").setInputFiles("tests/fixtures/small-dark.jpg");
  await expect(page.getByTestId("asset-grid").locator('[data-status="ready"]')).toHaveCount(1, {
    timeout: 60_000,
  });
  await page.getByRole("button", { name: "small-dark.jpg" }).click();

  const panel = page.getByTestId("generate-panel");
  await expect(panel.getByTestId("wizard")).toBeVisible();
  const issues = panel.getByTestId("photo-issues");
  await expect(issues).toContainText("The photo is small", { timeout: 15_000 });
  await expect(issues).toContainText("The photo is dark");

  // Price follows the options: 2 variants × (3 base + 1 furniture), then + 2 × 2 for high resolution.
  await panel.getByRole("radio", { name: "Japandi" }).click();
  await panel.getByLabel("Variants").selectOption("2");
  await expect(panel.getByRole("button", { name: "Generate · 8 cr." })).toBeVisible();
  await panel.getByLabel("High resolution").check();
  await expect(panel.getByText("18 cr. will remain")).toBeVisible();
  // Before the finish stage there is no style or furniture to pay for.
  await panel.getByRole("radio", { name: "White box" }).click();
  await expect(panel.getByTestId("styles")).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Generate · 10 cr." })).toBeVisible();
  await panel.getByRole("radio", { name: "Turnkey finish" }).click();

  const started = Date.now();
  await panel.getByRole("button", { name: "Generate · 12 cr." }).click();
  await expect(panel.getByTestId("job-list").locator('[data-status="done"]')).toHaveCount(1, {
    timeout: 60_000,
  });
  expect(Date.now() - started).toBeLessThan(60_000);
  await expect(panel.getByTestId("wizard")).toHaveCount(0);
  await expect(panel.getByTestId("result-grid").getByRole("button")).toHaveCount(2);
  await expect(page.getByTestId("balance")).toHaveText("18 cr.");

  await panel.getByTestId("result-grid").getByRole("button").first().click();
  const compare = page.getByTestId("compare");
  await expect(compare).toBeVisible();
  await compare.getByRole("slider", { name: "Before and after" }).fill("20");
  const download = await page.request.get((await panel.getByTestId("download").getAttribute("href"))!);
  expect(download.headers()["content-disposition"]).toContain("renovation-1.jpg");

  await page.getByTestId("balance").click();
  await expect(page.getByTestId("billing-balance")).toHaveText("18 credits");
  const ledger = page.getByTestId("ledger");
  await expect(ledger).toContainText("-12");
  await expect(ledger).toContainText("Welcome credits");
});
