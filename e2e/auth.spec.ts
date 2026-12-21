import { expect, test } from "@playwright/test";
import { latestLink, PASSWORD, signUp, unique } from "./helpers";

/**
 * Full account flow against the mail outbox (MAIL_PROVIDER=outbox, ALLOW_MAIL_OUTBOX_VIEW=1).
 * Runs once, on desktop: it creates real accounts.
 */
test.skip(({ isMobile }) => isMobile, "account flow runs once, on desktop");
test.describe.configure({ mode: "serial" });

test("sign up, verify, create workspace and project, invite a viewer who sees but cannot edit", async ({
  page,
  browser,
}) => {
  const ownerEmail = `owner-${unique()}@example.test`;
  const viewerEmail = `viewer-${unique()}@example.test`;

  // Consent is required.
  await page.goto("/en/sign-up");
  await page.getByLabel("Name").fill("Owner");
  await page.getByLabel("Email").fill(ownerEmail);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Please accept the terms and privacy policy.")).toBeVisible();

  await signUp(page, "Owner", ownerEmail, "/en/app");
  await expect(page).toHaveURL(/\/en\/app$/);

  await page.getByLabel("Company or workspace name").fill("Sunrise Development");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page.getByRole("heading", { name: "Sunrise Development" })).toBeVisible();
  await expect(page.getByText("Your role: Owner")).toBeVisible();

  await page.getByLabel(/Project name/).fill("Vake Residence");
  await page.getByRole("button", { name: "Add project" }).click();
  // A new residential complex opens on its own page; the dashboard lists it.
  await expect(page.getByRole("heading", { name: "Vake Residence" })).toBeVisible();
  await page.getByRole("link", { name: "Projects", exact: true }).click();
  await expect(page.getByTestId("project-list")).toContainText("Vake Residence");

  await page.getByRole("link", { name: "Team" }).click();
  await page.getByLabel("Email").fill(viewerEmail);
  await page.getByLabel("Role").selectOption("viewer");
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByTestId("invitation-list")).toContainText(viewerEmail);

  const inviteLink = await latestLink(page.request, viewerEmail, "/invite/");

  // The invitee opens the link in a fresh browser, signs up, and accepts.
  const invitee = await (await browser.newContext()).newPage();
  await invitee.goto(inviteLink);
  await expect(invitee.getByText("Sign in or create an account")).toBeVisible();
  await signUp(invitee, "Viewer", viewerEmail, inviteLink);
  await expect(invitee).toHaveURL(new RegExp(inviteLink.replace(/[/?]/g, "\\$&") + "$"));
  await expect(invitee.getByText("invited you as Viewer")).toBeVisible();
  await invitee.getByRole("button", { name: "Accept and open workspace" }).click();

  await expect(invitee.getByRole("heading", { name: "Sunrise Development" })).toBeVisible();
  await expect(invitee.getByTestId("project-list")).toContainText("Vake Residence");
  await expect(invitee.getByRole("button", { name: "Add project" })).toHaveCount(0);
  await expect(invitee.getByText("You can view projects")).toBeVisible();

  // Viewers cannot invite.
  await invitee.getByRole("link", { name: "Team" }).click();
  await expect(invitee.getByTestId("member-list")).toContainText(ownerEmail);
  await expect(invitee.getByRole("button", { name: "Send invitation" })).toHaveCount(0);

  // GDPR export.
  await invitee.getByRole("link", { name: "Account" }).click();
  const res = await invitee.request.get("/api/account/export");
  expect(res.status()).toBe(200);
  const data = await res.json();
  expect(data.user.email).toBe(viewerEmail);
  expect(JSON.stringify(data)).not.toMatch(/password/i);
});

test("protected pages send anonymous visitors to sign in", async ({ page }) => {
  await page.goto("/en/app/team");
  await expect(page).toHaveURL(/\/en\/sign-in\?next=/);
  expect((await page.request.get("/api/account/export")).status()).toBe(401);
});

test("legal pages render, subprocessors come from region config", async ({ page }) => {
  await page.goto("/ka/legal/subprocessors");
  await expect(page.locator("table")).toBeVisible();
  await page.goto("/ru/legal/privacy");
  await expect(page.locator("h1")).toBeVisible();
  const res = await page.goto("/en/legal/nonsense");
  expect(res?.status()).toBe(404);
});
