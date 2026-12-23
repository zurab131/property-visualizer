import { expect, test } from "@playwright/test";
import { ownerWithWorkspace } from "./helpers";

test.skip(({ isMobile }) => isMobile, "creates accounts; runs once, on desktop");

test("floor plan: recognize, calibrate, edit with undo/redo, save versions, restore", async ({ page }) => {
  await ownerWithWorkspace(page);
  await page.getByLabel(/Project name/).fill("Vake studio");
  await page.getByLabel("Type").selectOption("single");
  await page.getByRole("button", { name: "Add project" }).click();
  await page.getByLabel("Upload floor plan").setInputFiles("tests/fixtures/plans/plan-1-studio.png");
  await expect(page.getByTestId("asset-grid").locator('[data-status="ready"]')).toHaveCount(1, {
    timeout: 60_000,
  });
  await page.getByRole("button", { name: "plan-1-studio.png" }).click();

  const panel = page.getByTestId("plan-panel");
  await panel.getByRole("button", { name: "Recognize plan · 2 cr." }).click();
  await expect(panel.getByRole("link", { name: "Open plan editor" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("balance")).toHaveText("28 cr.");
  await panel.getByRole("link", { name: "Open plan editor" }).click();

  await expect(page.getByRole("heading", { name: "Plan editor" })).toBeVisible();
  await expect(page.getByText("5 walls · 3 openings · 2 rooms")).toBeVisible();
  await expect(page.getByTestId("versions").locator("li")).toHaveCount(1);

  // Scale by the unit's total area (written on the developer's plan).
  await page.getByTestId("calibrate-area").fill("30");
  await page.getByTestId("calibrate-area-apply").click();
  await expect(page.getByTestId("total-area")).toHaveText("30.0 m²");

  // Draw a wall, undo and redo it.
  const canvas = page.getByTestId("plan-canvas");
  const box = (await canvas.boundingBox())!;
  await page.getByTestId("tool-wall").click();
  await page.mouse.click(box.x + 40, box.y + 40);
  await page.mouse.click(box.x + 200, box.y + 40);
  await page.keyboard.press("Escape");
  await expect(page.getByText("6 walls · 3 openings · 2 rooms")).toBeVisible();
  await page.keyboard.press("Control+z");
  await expect(page.getByText("5 walls · 3 openings · 2 rooms")).toBeVisible();
  await page.getByTestId("redo").click();
  await expect(page.getByText("6 walls · 3 openings · 2 rooms")).toBeVisible();

  // Ceiling height and save as version 2.
  await page.getByTestId("ceiling-height").fill("2.9");
  await page.getByTestId("ceiling-height").press("Enter");
  await page.getByRole("button", { name: "Save version" }).click();
  await expect(page.getByText("Saved as version #2.")).toBeVisible();
  await expect(page.getByTestId("versions").locator("li")).toHaveCount(2);

  // The saved plan is what loads next time.
  await page.reload();
  await expect(page.getByText("6 walls · 3 openings · 2 rooms")).toBeVisible();
  await expect(page.getByTestId("ceiling-height")).toHaveValue("2.9");

  // Version 1 can be brought back; nothing is lost.
  await page.getByTestId("versions").locator("li").nth(1).getByRole("button", { name: "Restore" }).click();
  await expect(page.getByText("Restored as version #3.")).toBeVisible();
  await expect(page.getByText("5 walls · 3 openings · 2 rooms")).toBeVisible();
  await expect(page.getByTestId("versions").locator("li")).toHaveCount(3);
});
