import { expect, test, type Browser } from "@playwright/test";
import { emptyPlan } from "../src/lib/floorplan/schema";
import { ownerWithWorkspace } from "./helpers";

const rect = (x: number, y: number, w: number, h: number) => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];

const plan = {
  ...emptyPlan(),
  walls: [
    { id: "n", a: { x: 0, y: 0 }, b: { x: 8, y: 0 }, thickness: 0.3, exterior: true },
    { id: "s", a: { x: 0, y: 4 }, b: { x: 8, y: 4 }, thickness: 0.3, exterior: true },
    { id: "w", a: { x: 0, y: 0 }, b: { x: 0, y: 4 }, thickness: 0.3, exterior: true },
    { id: "e", a: { x: 8, y: 0 }, b: { x: 8, y: 4 }, thickness: 0.3, exterior: true },
    { id: "mid", a: { x: 4, y: 0 }, b: { x: 4, y: 4 }, thickness: 0.12, exterior: false },
  ],
  openings: [{ id: "door", wallId: "mid", kind: "door", offset: 1.5, width: 0.9 }],
  rooms: [
    { id: "a", name: "Living", type: "living", polygon: rect(0.15, 0.15, 3.79, 3.7) },
    { id: "b", name: "Bedroom", type: "bedroom", polygon: rect(4.06, 0.15, 3.79, 3.7) },
  ],
};

/** The developer (desktop, signed in) prepares a published tour with a renovation and three packages. */
async function developerPublishesTour(browser: Browser, baseURL: string) {
  const context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const email = await ownerWithWorkspace(page);
  await page.getByLabel(/Project name/).fill("Vake Residence");
  await page.getByLabel("Type").selectOption("single");
  await page.getByRole("button", { name: "Add project" }).click();
  await page.getByLabel("Choose photos").setInputFiles("tests/fixtures/room-2.jpg");
  await expect(page.getByTestId("asset-grid").locator('[data-status="ready"]')).toHaveCount(1, {
    timeout: 60_000,
  });
  await page.getByTestId("tour-link").click();
  await page.waitForURL(/\/tour$/);
  const unitId = page.url().split("/units/")[1]!.split("/")[0]!;
  const [asset] = (await (await page.request.get(`/api/units/${unitId}/assets`)).json()) as { id: string }[];
  expect((await page.request.post(`/api/units/${unitId}/floorplan`, { data: { plan } })).status()).toBe(201);
  // A Japandi renovation of the photo (mock provider): before/after of the turnkey package.
  const job = await page.request.post("/api/jobs", {
    data: { assetId: asset!.id, variants: 1, stage: "finished", style: "japandi", furniture: true },
  });
  expect(job.status()).toBe(201);
  await expect
    .poll(
      async () => {
        const res = (await (await page.request.get(`/api/assets/${asset!.id}/jobs`)).json()) as {
          jobs: { status: string }[];
        };
        return res.jobs[0]?.status;
      },
      { timeout: 60_000 },
    )
    .toBe("done");

  // Create the page: starter packages follow the renovated style.
  await page.getByTestId("create-tour").click();
  const rows = page.getByTestId("package-row");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1).getByLabel("Name")).toHaveValue("Turnkey · Japandi");
  const add = page.getByTestId("package-new");
  await add.getByLabel("Name").fill("Loft premium");
  await add.getByLabel("Style").selectOption("loft");
  await add.getByLabel(/Price/).fill("18500");
  await add.getByRole("button", { name: "Add package" }).click();
  await expect(rows).toHaveCount(3);

  const settings = page.getByTestId("tour-settings");
  await settings.getByLabel("Contact person").fill("Nino, sales");
  await settings.getByLabel("Contact phone").fill("599 12 34 56");
  await settings.getByLabel("Unit price").fill("120000");
  await settings.getByLabel("Show the price on the page").check();
  await settings.getByTestId("save-settings").click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await expect(page.getByTestId("embed-locked")).toBeVisible();

  await page.getByTestId("toggle-publish").click();
  await expect(page.getByTestId("tour-status")).toContainText("Published");
  const url = await page.getByTestId("tour-url").inputValue();
  return { context, page, email, unitId, url: new URL(url).pathname };
}

test("public tour on a phone: switch the finish, send a request; the team sees it with the variant and gets an email", async ({
  page,
  browser,
  isMobile,
}) => {
  test.skip(!isMobile, "acceptance runs on the mobile viewport");
  test.setTimeout(180_000);
  const baseURL = test.info().project.use.baseURL!;
  const dev = await developerPublishesTour(browser, baseURL);

  // --- the buyer: no account, Pixel 7 -------------------------------------------------------
  // Each run is a different visitor for the per-address request limit (behind the proxy in production
  // the platform sets this header).
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `198.51.100.${Math.floor(Math.random() * 250)}` });
  await page.goto(dev.url);
  await expect(page.getByRole("heading", { name: "Vake Residence" })).toBeVisible();
  await expect(page.getByTestId("facts")).toContainText("$120,000");
  await expect(page.getByTestId("contacts")).toContainText("+995 599 12 34 56");
  await expect(page.getByTestId("disclaimer")).toContainText("not an offer");
  await expect(page.getByTestId("watermark")).toBeVisible(); // trial plan

  const switcher = page.getByTestId("package-switcher");
  await expect(switcher.getByRole("radio")).toHaveText([
    /White box/,
    /Turnkey · Japandi/,
    /Loft premium.*18,500/,
  ]);
  await expect(switcher.getByRole("radio", { name: /White box/ })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("tour-compare")).toHaveCount(0); // no white-box renovation yet
  await expect(page.getByTestId("viewer")).toHaveAttribute("data-ready", "true", { timeout: 30_000 });

  await switcher.getByRole("radio", { name: /Turnkey · Japandi/ }).click();
  await expect(switcher.getByRole("radio", { name: /Turnkey · Japandi/ })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  const compare = page.getByTestId("tour-compare");
  await expect(compare).toBeVisible();
  await expect(compare.locator("img").nth(1)).toHaveJSProperty("complete", true);
  expect(
    await compare
      .locator("img")
      .nth(1)
      .evaluate((img: HTMLImageElement) => img.naturalWidth),
  ).toBeGreaterThan(0);

  const form = page.getByTestId("lead-form");
  await expect(form.getByTestId("lead-package")).toContainText("Turnkey · Japandi");
  await form.getByLabel("Name").fill("Giorgi");
  await form.getByLabel("Phone or messenger number").fill("+995 577 00 11 22");
  await form.getByLabel("Comment").fill("Is the turnkey finish ready by summer?");
  await form.getByRole("checkbox").check();
  await page.waitForTimeout(2600); // people take a moment; instant posts are treated as bots
  await form.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByTestId("lead-sent")).toBeVisible();

  // --- the developer sees it ----------------------------------------------------------------
  await dev.page.goto("/en/app/leads");
  const lead = dev.page.getByTestId("lead").first();
  await expect(lead).toContainText("Giorgi");
  await expect(lead).toContainText("+995 577 00 11 22");
  await expect(lead.getByTestId("lead-variant")).toContainText("Turnkey · Japandi");
  await expect(lead.getByTestId("lead-variant")).toContainText("Japandi");
  await expect(lead.getByTestId("lead-snapshot")).toBeVisible();
  expect(
    await lead.getByTestId("lead-snapshot").evaluate((img: HTMLImageElement) => img.naturalWidth),
  ).toBeGreaterThan(0);

  const mails = (await (
    await dev.page.request.get(`/api/dev/mail?to=${encodeURIComponent(dev.email)}`)
  ).json()) as {
    subject: string;
    text: string;
  }[];
  const mail = mails.find((m) => m.subject.startsWith("New request"));
  expect(mail?.subject).toBe("New request: Vake Residence");
  expect(mail?.text).toContain("Turnkey · Japandi");
  expect(mail?.text).toContain("+995 577 00 11 22");

  // Analytics: the view and the lead are counted against the package.
  await dev.page.goto(`/en/app/units/${dev.unitId}/tour`);
  const report = dev.page.getByTestId("tour-report");
  await expect(
    report.getByTestId("report-row").filter({ hasText: "Turnkey · Japandi" }).getByTestId("report-leads"),
  ).toHaveText("1");
  await dev.context.close();
});

test("an unknown tour is not found; the cabinet refuses to be framed", async ({ page, isMobile }) => {
  test.skip(isMobile, "desktop");
  await page.goto("/en/t/doesnotexist1");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  const frame = await page.request.get("/en/app");
  expect(frame.headers()["x-frame-options"]).toBe("DENY");
});
