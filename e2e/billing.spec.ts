import { expect, test } from "@playwright/test";
import { ownerWithWorkspace, signInOrUp } from "./helpers";

test.skip(({ isMobile }) => isMobile, "creates accounts; runs once, on desktop");

test("buy a credit pack and subscribe through the test provider; balance, plan and payments update", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await ownerWithWorkspace(page);
  await page.getByTestId("balance").click();
  await expect(page.getByTestId("billing-balance")).toHaveText("30 credits");
  await expect(page.getByTestId("plan-name")).toHaveText("Trial");
  // New workspaces in Georgia start in lari; switch to dollars.
  await page.getByTestId("currency").selectOption("USD");
  await expect(page.getByTestId("packs")).toContainText("$39");

  await page.getByTestId("buy-pack-150").click();
  await page.waitForURL(/mock-pay/);
  await expect(page.getByTestId("mock-amount")).toHaveText("$39");
  await page.getByTestId("mock-pay").click();
  await page.waitForURL(/billing\?paid=1/);
  await expect(page.getByTestId("billing-balance")).toHaveText("180 credits");
  await expect(page.getByTestId("payments")).toContainText("Credit pack");
  await expect(page.getByTestId("payments")).toContainText("paid");
  await expect(page.getByTestId("ledger")).toContainText("+150");

  await page.getByTestId("plan-start").click();
  await page.waitForURL(/mock-pay/);
  await page.getByTestId("mock-pay").click();
  await page.waitForURL(/billing\?paid=1/);
  await expect(page.getByTestId("plan-name")).toHaveText("Start");
  await expect(page.getByTestId("billing-balance")).toHaveText("380 credits");
  await expect(page.getByTestId("subscription")).toContainText("Renews on");
  await expect(page.getByTestId("currency")).toHaveCount(0); // fixed while subscribed

  page.once("dialog", (d) => void d.accept());
  await page.getByTestId("cancel-subscription").click();
  await expect(page.getByTestId("subscription")).toContainText("Ends on");
});

test("platform admin: report, organization credits and contract invoice; others get 404", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  // A customer workspace to manage.
  const customer = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  const cpage = await customer.newPage();
  await ownerWithWorkspace(cpage, "Contract Builders");
  await cpage.goto("/en/app/admin");
  await expect(cpage.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await expect(cpage.getByTestId("admin-totals")).toHaveCount(0);
  await expect(cpage.getByTestId("admin-link")).toHaveCount(0);

  await signInOrUp(page, "Admin", "e2e-admin@example.test");
  await page.goto("/en/app/admin");
  await expect(page.getByTestId("admin-totals")).toBeVisible();
  await expect(page.getByTestId("admin-days").locator("tbody tr")).toHaveCount(30);

  await page.getByRole("link", { name: "Organizations" }).click();
  await page.getByLabel("Name or slug").fill("Contract Builders");
  await page.getByRole("button", { name: "Find" }).click();
  await page.getByTestId("admin-orgs").getByRole("link", { name: "Contract Builders" }).first().click();
  await expect(page.getByTestId("admin-org-name")).toHaveText("Contract Builders");

  const adjust = page.getByTestId("admin-adjust");
  await adjust.getByLabel("Amount (+/−)").fill("70");
  await adjust.getByLabel("Reason (shown in the journal)").fill("pilot bonus");
  await adjust.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("100 credits")).toBeVisible();

  const invoice = page.getByTestId("admin-invoice");
  await invoice.getByLabel("Description").fill("Pilot contract, 3 months");
  await invoice.getByLabel("Amount").fill("600");
  await invoice.getByLabel("Currency").selectOption("USD");
  await invoice.getByLabel("Credits").fill("1000");
  await invoice.getByLabel("Plan").selectOption("business");
  await invoice.getByLabel("Months").fill("3");
  await invoice.getByRole("button", { name: "Issue and email" }).click();
  const row = page.getByTestId("admin-invoices").locator("tr").first();
  await expect(row).toContainText("open");

  // The customer sees the invoice to pay.
  await cpage.goto("/en/app/billing");
  await expect(cpage.getByTestId("open-invoices")).toContainText("Pilot contract, 3 months");

  await row.getByTestId("confirm-invoice").click();
  await expect(page.getByTestId("admin-invoices").locator("tr").first()).toContainText("paid");
  await expect(page.getByText("1,100 credits")).toBeVisible();

  await cpage.reload();
  await expect(cpage.getByTestId("plan-name")).toHaveText("Business");
  await expect(cpage.getByTestId("billing-balance")).toHaveText("1,100 credits");
  await expect(cpage.getByTestId("current-plan")).toContainText("Contract until");
  await customer.close();
});
