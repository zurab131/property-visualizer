import { readFileSync } from "node:fs";
import type { PgBoss } from "pg-boss";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const hasDb = Boolean(process.env.TEST_DATABASE_URL);
let boss: PgBoss | undefined;

beforeAll(async () => {
  if (!hasDb) return;
  process.env.JOB_RUNNER = "queue";
  boss = await (await import("@/worker/index")).startWorker();
}, 60_000);

afterAll(async () => {
  process.env.JOB_RUNNER = "inline";
  await boss?.stop({ graceful: false, timeout: 2000 });
});

describe.skipIf(!hasDb)("pg-boss worker", () => {
  it("processes an upload queued by the web app", async () => {
    const h = await import("./helpers");
    const { db } = await import("@/server/db");
    const { loadOrgContext } = await import("@/server/org-context");
    const { projectRepo } = await import("@/server/projects");
    const { assetRepo } = await import("@/server/assets/service");
    const { getStorage } = await import("@/server/storage");
    const { enqueue } = await import("@/server/jobs/queue");
    const { jobNames } = await import("@/server/jobs/names");

    const user = await h.makeUser();
    const org = await h.makeOrg(user.id);
    const ctx = await loadOrgContext(user.id, org.id);
    const project = await projectRepo(ctx).create({ name: "Flat", kind: "single" });
    const bytes = readFileSync("tests/fixtures/room-3.png");
    const { assetId } = await assetRepo(ctx).createUpload({
      unitId: project.units[0]!.id,
      kind: "photo",
      name: "r.png",
      type: "image/png",
      size: bytes.length,
    });
    const asset = await db.asset.findUniqueOrThrow({ where: { id: assetId } });
    await getStorage().put(asset.storageKey, bytes, "image/png");
    await assetRepo(ctx).completeUpload(assetId);
    await enqueue(jobNames.processAsset, { assetId });

    const until = Date.now() + 20_000;
    let status = "processing";
    while (Date.now() < until && status === "processing") {
      await new Promise((r) => setTimeout(r, 200));
      status = (await db.asset.findUniqueOrThrow({ where: { id: assetId } })).status;
    }
    expect(status).toBe("ready");
  }, 30_000);
});
