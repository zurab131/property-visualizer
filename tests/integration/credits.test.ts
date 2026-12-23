import { readFileSync } from "node:fs";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type * as Helpers from "./helpers";

const hasDb = Boolean(process.env.TEST_DATABASE_URL);

let db: typeof import("@/server/db").db;
let credits: typeof import("@/server/credits").credits;
let InsufficientCredits: typeof import("@/server/credits").InsufficientCredits;
let loadOrgContext: typeof import("@/server/org-context").loadOrgContext;
let projectRepo: typeof import("@/server/projects").projectRepo;
let assetRepo: typeof import("@/server/assets/service").assetRepo;
let processAsset: typeof import("@/server/assets/process").processAsset;
let getStorage: typeof import("@/server/storage").getStorage;
let gen: typeof import("@/server/generation");
let ai: typeof import("@/server/ai");
let mock: typeof import("@/server/ai/mock");
let priceRows: typeof import("@/server/pricing").priceRows;
let cleanupAbandonedUploads: typeof import("@/server/assets/cleanup").cleanupAbandonedUploads;
let h: typeof Helpers;

beforeAll(async () => {
  if (!hasDb) return;
  ({ db } = await import("@/server/db"));
  ({ credits, InsufficientCredits } = await import("@/server/credits"));
  ({ loadOrgContext } = await import("@/server/org-context"));
  ({ projectRepo } = await import("@/server/projects"));
  ({ assetRepo } = await import("@/server/assets/service"));
  ({ processAsset } = await import("@/server/assets/process"));
  ({ getStorage } = await import("@/server/storage"));
  ({ priceRows } = await import("@/server/pricing"));
  ({ cleanupAbandonedUploads } = await import("@/server/assets/cleanup"));
  gen = await import("@/server/generation");
  ai = await import("@/server/ai");
  mock = await import("@/server/ai/mock");
  h = await import("./helpers");
});

afterEach(() => {
  if (hasDb) ai.setAiForTests(null);
  delete process.env.AI_DAILY_LIMIT_USD;
});

async function orgWith(balance: number) {
  const user = await h.makeUser();
  const org = await h.makeOrg(user.id);
  if (balance > 0) await credits.grant(org.id, balance, `test:${org.id}:seed`);
  return { user, org, ctx: await loadOrgContext(user.id, org.id) };
}

async function readyPhoto(ctx: Awaited<ReturnType<typeof orgWith>>["ctx"]) {
  const project = await projectRepo(ctx).create({ name: "Flat", kind: "single" });
  const unitId = project.units[0]!.id;
  const bytes = readFileSync("tests/fixtures/room-2.jpg");
  const { assetId } = await assetRepo(ctx).createUpload({
    unitId,
    kind: "photo",
    name: "r.jpg",
    type: "image/jpeg",
    size: bytes.length,
  });
  const asset = await db.asset.findUniqueOrThrow({ where: { id: assetId } });
  await getStorage().put(asset.storageKey, bytes, "image/jpeg");
  await assetRepo(ctx).completeUpload(assetId);
  await processAsset(assetId);
  return assetId;
}

const waitFor = async (check: () => Promise<boolean>, ms = 10_000) => {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("timeout");
};

describe.skipIf(!hasDb)("credit ledger", () => {
  it("price in the database equals the table", async () => {
    const rows = await priceRows("renovation");
    expect(rows.find((r) => r.option === "base")?.credits).toBe(3);
    expect(rows.find((r) => r.option === "hd")?.credits).toBe(2);
  });

  it("refuses to go below zero and records nothing then", async () => {
    const { org } = await orgWith(5);
    await expect(
      credits.charge({ organizationId: org.id, amount: 6, jobId: `over-${org.id}` }),
    ).rejects.toBeInstanceOf(InsufficientCredits);
    expect(await credits.balance(org.id)).toBe(5);
    expect((await credits.reconcile(org.id)).ok).toBe(true);
  });

  it("the same idempotency key is applied once", async () => {
    const { org } = await orgWith(10);
    await credits.charge({ organizationId: org.id, amount: 4, jobId: `j1-${org.id}` });
    await credits.refund({ organizationId: org.id, amount: 4, jobId: `j1-${org.id}` });
    await credits.refund({ organizationId: org.id, amount: 4, jobId: `j1-${org.id}` });
    expect(await credits.balance(org.id)).toBe(10);
    expect(await db.creditLedgerEntry.count({ where: { organizationId: org.id } })).toBe(3);
  });

  it("balance equals the ledger sum under concurrent charges", async () => {
    const { org } = await orgWith(30);
    const results = await Promise.allSettled(
      Array.from({ length: 25 }, (_, i) =>
        credits.charge({ organizationId: org.id, amount: 3, jobId: `c-${org.id}-${i}` }),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(10);
    const { cached, sum, ok } = await credits.reconcile(org.id);
    expect(ok).toBe(true);
    expect(cached).toBe(0);
    expect(sum).toBe(0);
  });
});

describe.skipIf(!hasDb)("generation jobs", () => {
  it("charges the quoted price, runs the mock and stores variants", async () => {
    const { org, ctx } = await orgWith(30);
    const assetId = await readyPhoto(ctx);
    const job = await gen
      .generationRepo(ctx)
      .startRenovation({ assetId, variants: 2, hd: true, stage: "finished", style: "scandinavian" });
    expect(job.creditsCharged).toBe(10);
    expect(await credits.balance(org.id)).toBe(20);
    await waitFor(
      async () => (await db.generationJob.findUniqueOrThrow({ where: { id: job.id } })).status === "done",
    );
    const done = await db.generationJob.findUniqueOrThrow({ where: { id: job.id } });
    const images = gen.resultImages(done);
    expect(images).toHaveLength(2);
    expect(await getStorage().head(images[0]!.key)).toBeGreaterThan(0);
    expect(done.model).toBe("mock-renovation-1");
    expect(Number(done.providerCostUsd)).toBe(0);
    expect(done.durationMs).toBeGreaterThanOrEqual(0);
  });

  it("not enough credits: no job is created", async () => {
    const { ctx } = await orgWith(2);
    const assetId = await readyPhoto(ctx);
    await expect(
      gen
        .generationRepo(ctx)
        .startRenovation({ assetId, variants: 1, hd: false, stage: "finished", style: "modern" }),
    ).rejects.toBeInstanceOf(InsufficientCredits);
    expect(await db.generationJob.count({ where: { assetId } })).toBe(0);
  });

  it("a failed job refunds the credits (after retrying temporary errors)", async () => {
    const { org, ctx } = await orgWith(30);
    const assetId = await readyPhoto(ctx);
    let calls = 0;
    ai.setAiForTests({
      vision: mock.mockVision,
      imageEdit: {
        ...mock.mockImageEdit,
        async renovate() {
          calls++;
          throw new ai.RetryableAiError("provider down");
        },
      },
    });
    const job = await gen
      .generationRepo(ctx)
      .startRenovation({ assetId, variants: 4, hd: false, stage: "finished", style: "loft" });
    await waitFor(
      async () => (await db.generationJob.findUniqueOrThrow({ where: { id: job.id } })).status === "failed",
      15_000,
    );
    expect(calls).toBe(3);
    expect(await credits.balance(org.id)).toBe(30);
    const entries = await db.creditLedgerEntry.findMany({
      where: { jobId: job.id },
      orderBy: { createdAt: "asc" },
    });
    expect(entries.map((e) => [e.type, e.amount])).toEqual([
      ["charge", -12],
      ["refund", 12],
    ]);
    expect((await credits.reconcile(org.id)).ok).toBe(true);
  });

  it("over the daily limit, paid jobs pause, the admin is told once, and they resume later", async () => {
    process.env.AI_DAILY_LIMIT_USD = "1000000";
    // Use a fresh "today": clear paid jobs left by other tests.
    await db.generationJob.deleteMany({ where: { paid: true } });
    await db.aiUsage.deleteMany({ where: { costUsd: { gt: 0 } } });
    await db.systemState.deleteMany({ where: { key: "ai_limit_alert" } });
    const { ctx } = await orgWith(100);
    const assetId = await readyPhoto(ctx);
    const since = new Date();
    ai.setAiForTests({
      vision: mock.mockVision,
      imageEdit: {
        ...mock.mockImageEdit,
        name: "paid-mock",
        paid: true,
        estimateCostUsd: () => 1.5,
        async renovate(req) {
          return { ...(await mock.mockImageEdit.renovate(req)), costUsd: 1.5 };
        },
      },
    });
    process.env.AI_DAILY_LIMIT_USD = "2";
    const repo = gen.generationRepo(ctx);
    const input = { assetId, variants: 1, hd: false, stage: "finished", style: "modern" } as const;
    const first = await repo.startRenovation(input);
    expect(first.status).toBe("queued");
    await waitFor(
      async () => (await db.generationJob.findUniqueOrThrow({ where: { id: first.id } })).status === "done",
    );
    const second = await repo.startRenovation(input);
    const third = await repo.startRenovation(input);
    expect(second.status).toBe("paused");
    expect(third.status).toBe("paused");
    expect(
      await db.devMail.count({
        where: { to: "admin@example.test", subject: { contains: "limit" }, createdAt: { gte: since } },
      }),
    ).toBe(1);

    expect(await gen.resumePausedJobs()).toBe(0);
    process.env.AI_DAILY_LIMIT_USD = "10";
    expect(await gen.resumePausedJobs()).toBe(2);
    await waitFor(
      async () =>
        (await db.generationJob.count({ where: { id: { in: [second.id, third.id] }, status: "done" } })) ===
        2,
    );
    await db.generationJob.deleteMany({ where: { paid: true } });
    await db.aiUsage.deleteMany({ where: { costUsd: { gt: 0 } } });
  });

  it("other organizations cannot start jobs on someone else's photo", async () => {
    const { ctx } = await orgWith(30);
    const assetId = await readyPhoto(ctx);
    const { ctx: other } = await orgWith(30);
    await expect(
      gen
        .generationRepo(other)
        .startRenovation({ assetId, variants: 1, hd: false, stage: "finished", style: "modern" }),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});

describe.skipIf(!hasDb)("maintenance", () => {
  it("removes uploads that were never finished", async () => {
    const { ctx } = await orgWith(0);
    const project = await projectRepo(ctx).create({ name: "Flat", kind: "single" });
    const { assetId } = await assetRepo(ctx).createUpload({
      unitId: project.units[0]!.id,
      kind: "photo",
      name: "a.jpg",
      type: "image/jpeg",
      size: 10,
    });
    await db.asset.update({
      where: { id: assetId },
      data: { createdAt: new Date(Date.now() - 48 * 3600_000) },
    });
    expect(await cleanupAbandonedUploads()).toBeGreaterThanOrEqual(1);
    expect(await db.asset.findUnique({ where: { id: assetId } })).toBeNull();
  });
});
