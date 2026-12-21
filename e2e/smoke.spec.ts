import { expect, test } from "@playwright/test";

test("health endpoint responds", async ({ request }) => {
  const res = await request.get("/api/health");
  expect(res.ok()).toBe(true);
  expect(await res.json()).toEqual({ status: "ok" });
});

for (const [browserLocale, expected] of [
  ["ka-GE", "/ka"],
  ["ru-RU", "/ru"],
  ["fr-FR", "/en"],
] as const) {
  test(`root redirects browser locale ${browserLocale} to ${expected}`, async ({ browser }) => {
    const context = await browser.newContext({ locale: browserLocale });
    const page = await context.newPage();
    await page.goto("/");
    await expect(page).toHaveURL(new RegExp(`${expected}$`));
    await context.close();
  });
}

test("language switcher changes language and keeps the page", async ({ page }) => {
  await page.goto("/en/sign-in");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.getByRole("button", { name: "ქარ" }).click();
  await expect(page).toHaveURL(/\/ka\/sign-in$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "ka");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/[\u10A0-\u10FF]/);
});

for (const locale of ["ka", "ru", "en"]) {
  test(`landing renders in ${locale} without overflow`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`/${locale}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("slider")).toBeAttached();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  });
}

test("before/after slider works from the keyboard", async ({ page }) => {
  await page.goto("/en", { waitUntil: "networkidle" });
  const slider = page.getByRole("slider", { name: "Before and after comparison" });
  await slider.focus();
  await slider.press("Home");
  await expect(slider).toHaveValue("0");
  await slider.press("End");
  await expect(slider).toHaveValue("100");
});

test("unknown page shows localized 404", async ({ page }) => {
  const res = await page.goto("/ru/does-not-exist");
  expect(res?.status()).toBe(404);
  await expect(page.getByText("Страница не найдена")).toBeVisible();
});

// Until the first RTL language (Arabic) ships, force RTL to catch physical left/right layout bugs.
for (const path of ["/en", "/en/sign-up"]) {
  test(`${path} holds up in RTL mode`, async ({ page }) => {
    await page.goto(path, { waitUntil: "networkidle" });
    await page.evaluate(() => document.documentElement.setAttribute("dir", "rtl"));
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
    if (path === "/en") {
      const slider = page.getByRole("slider");
      await slider.focus();
      await slider.press("Home");
      await expect(slider).toHaveValue("0");
    }
  });
}

test("html dir attribute follows the locale", async ({ page }) => {
  await page.goto("/ka");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
});

test("landing calls to action leads to sign-up", async ({ page }) => {
  await page.goto("/en");
  await page.getByRole("link", { name: "Try for free" }).first().click();
  await expect(page).toHaveURL(/\/en\/sign-up$/);
});
