import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import exifr from "exifr";
import { ownerWithWorkspace } from "./helpers";

test.skip(({ isMobile }) => isMobile, "creates accounts; runs once, on desktop");

const fixture = (name: string) => `tests/fixtures/${name}`;

async function waitForReady(page: Page, count: number) {
  await expect(page.getByTestId("asset-grid").locator('[data-status="ready"]')).toHaveCount(count, {
    timeout: 60_000,
  });
}

test("developer: complex → building → floors → unit → room, then upload photos and a plan", async ({
  page,
}) => {
  await ownerWithWorkspace(page);

  await page.getByLabel(/Project name/).fill("Vake Park");
  await page.getByLabel("Type").selectOption("development");
  await page.getByRole("button", { name: "Add project" }).click();
  await expect(page.getByRole("heading", { name: "Vake Park" })).toBeVisible();

  await page.getByLabel(/Building name/).fill("Block A");
  await page.getByRole("button", { name: "Add building" }).click();
  await expect(page.getByTestId("building-name")).toHaveText("Block A");

  await page.getByLabel("From").fill("1");
  await page.getByLabel("To").fill("3");
  await page.getByRole("button", { name: "Add floors" }).click();
  const floor2 = page.getByRole("listitem").filter({ hasText: "Floor 2" });
  await expect(floor2).toBeVisible();
  await floor2.getByLabel("Unit no.").fill("12");
  await floor2.getByRole("button", { name: "Add" }).click();
  await floor2.getByRole("link", { name: "12" }).click();

  await expect(page.getByRole("heading", { name: "12", level: 1 })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Floor 2");

  await page.getByLabel("Room name").fill("Living room");
  await page.getByRole("button", { name: "Add room" }).click();
  await expect(page.getByTestId("room-filters").getByRole("button", { name: /Living room/ })).toBeVisible();

  // Acceptance: three photos and a plan in under a minute.
  const started = Date.now();
  await page
    .getByLabel("Choose photos")
    .setInputFiles([fixture("room-gps-rotated.jpg"), fixture("room-2.jpg"), fixture("room-3.png")]);
  await page.getByLabel("Upload floor plan").setInputFiles(fixture("plan.png"));
  await waitForReady(page, 4);
  expect(Date.now() - started).toBeLessThan(60_000);

  // HEIC from an iPhone is accepted and converted.
  await page.getByLabel("Choose photos").setInputFiles(fixture("rotated-gps.heic"));
  await waitForReady(page, 5);

  // Location is stripped from the copy that is shown.
  await page.getByRole("button", { name: "room-gps-rotated.jpg" }).click();
  await expect(page.getByText("Location removed from shared copies")).toBeVisible();
  const image = page.getByTestId("canvas").locator("img");
  await expect(image).toBeVisible();
  const shown = await page.request.get((await image.getAttribute("src"))!);
  expect(shown.ok()).toBe(true);
  const bytes = Buffer.from(await shown.body());
  expect(await exifr.gps(bytes).catch(() => undefined)).toBeUndefined();
  // EXIF rotation applied: the 1200×800 photo is portrait.
  await expect(page.getByText("room-gps-rotated.jpg · 800×1200")).toBeVisible();

  // Assign it to the room and filter by room.
  await page.getByLabel("Room", { exact: true }).selectOption({ label: "Living room" });
  await page
    .getByTestId("room-filters")
    .getByRole("button", { name: /Living room/ })
    .click();
  await expect(page.getByTestId("asset-grid").getByRole("button")).toHaveCount(1);
  await page
    .getByTestId("room-filters")
    .getByRole("button", { name: /All files/ })
    .click();

  // Invalid files: a fake JPEG is rejected by its content; an oversized file never leaves the browser.
  await page.getByLabel("Choose photos").setInputFiles(fixture("not-an-image.jpg"));
  await expect(page.getByTestId("asset-grid").locator('[data-status="rejected"]')).toHaveCount(1, {
    timeout: 30_000,
  });
  await page.getByLabel("Choose photos").setInputFiles({
    name: "huge.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.alloc(41 * 1024 * 1024, 1),
  });
  await expect(page.getByTestId("upload-queue")).toContainText("The file is too large.");

  // Delete a file.
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "room-2.jpg" }).click();
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("button", { name: "room-2.jpg" })).toHaveCount(0);
});

test("private owner: a single apartment opens straight in its workspace", async ({ page }) => {
  await ownerWithWorkspace(page, "Nino");
  await page.getByLabel(/Project name/).fill("My flat in Saburtalo");
  await page.getByLabel("Type").selectOption("single");
  await page.getByRole("button", { name: "Add project" }).click();
  await expect(page).toHaveURL(/\/en\/app\/units\//);
  await expect(page.getByRole("heading", { name: "My flat in Saburtalo", level: 1 })).toBeVisible();
  await expect(page.getByText("Upload photos of the empty rooms")).toBeVisible();
  // The phone camera can be used directly.
  await expect(page.getByLabel("Take a photo")).toHaveAttribute("capture", "environment");
  expect(readFileSync(fixture("plan.png")).length).toBeGreaterThan(0);
});
