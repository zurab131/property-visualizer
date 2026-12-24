import { vi } from "vitest";

/**
 * Integration tests run against a real, migrated Postgres database: TEST_DATABASE_URL
 * (CI sets it; locally e.g. postgresql://app:app@localhost:5432/app_test).
 * Without it the suites are skipped, so `pnpm test` works on machines without Postgres.
 */
if (process.env.TEST_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-123";
  process.env.BETTER_AUTH_URL ??= "http://localhost:3000";
  process.env.MAIL_PROVIDER = "outbox";
}

process.env.STORAGE_PROVIDER = "local";
process.env.STORAGE_LOCAL_DIR ??= `${process.env.TMPDIR ?? "/tmp"}/app-test-storage-${process.pid}`;
process.env.MOCK_AI_LATENCY_MS = "0";
process.env.JOB_RUNNER = "inline";
process.env.ADMIN_EMAIL = "admin@example.test";

// Server code translates with next-intl's server API, which only loads under React Server
// Components. Outside Next, give it the same messages through the plain translator.
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  const load = async (locale: string) => (await import(`../../messages/${locale}.json`)).default;
  return {
    getTranslations: async (opts?: string | { locale?: string; namespace?: string }) => {
      const { locale = "en", namespace } = typeof opts === "string" ? { namespace: opts } : (opts ?? {});
      return createTranslator({
        locale: locale as "en",
        messages: await load(locale),
        namespace: namespace as never,
      });
    },
  };
});
