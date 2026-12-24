import { expect, type APIRequestContext, type Page } from "@playwright/test";

export const PASSWORD = "correct-horse-battery";
export const unique = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export async function latestLink(request: APIRequestContext, to: string, pathPart: string) {
  let link: string | undefined;
  await expect
    .poll(
      async () => {
        const res = await request.get(`/api/dev/mail?to=${encodeURIComponent(to)}`);
        const mails = (await res.json()) as { text: string }[];
        link = mails
          .flatMap((m) => m.text.match(/https?:\/\/\S+/g) ?? [])
          .find((url) => url.includes(pathPart));
        return link;
      },
      { timeout: 15_000 },
    )
    .toBeTruthy();
  // Mails carry BETTER_AUTH_URL; follow the path on the server under test.
  const url = new URL(link!);
  return url.pathname + url.search;
}

export async function signUp(page: Page, name: string, email: string, next?: string) {
  await page.goto(`/en/sign-up${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await page.goto(await latestLink(page.request, email, "verify-email"));
}

/** A verified owner with a fresh workspace, signed in on `page`. */
export async function ownerWithWorkspace(page: Page, workspace = "Sunrise Development") {
  const email = `owner-${unique()}@example.test`;
  await signUp(page, "Owner", email, "/en/app");
  await page.getByLabel("Company or workspace name").fill(workspace);
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page.getByRole("heading", { name: workspace })).toBeVisible();
  return email;
}

/** Signs in with the e2e password, creating (and verifying) the account the first time. */
export async function signInOrUp(page: Page, name: string, email: string) {
  await page.goto("/en/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  try {
    await page.waitForURL(/\/en\/app/, { timeout: 5_000 });
  } catch {
    await signUp(page, name, email, "/en/app");
  }
}
