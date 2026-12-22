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
