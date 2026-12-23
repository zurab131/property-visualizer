import { readFileSync } from "node:fs";
import sharp from "sharp";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type * as Helpers from "./helpers";

const hasDb = Boolean(process.env.TEST_DATABASE_URL);

let db: typeof import("@/server/db").db;
let credits: typeof import("@/server/credits").credits;
let loadOrgContext: typeof import("@/server/org-context").loadOrgContext;
let projectRepo: typeof import("@/server/projects").projectRepo;
let assetRepo: typeof import("@/server/assets/service").assetRepo;
let getStorage: typeof import("@/server/storage").getStorage;
let handlers: typeof import("@/server/jobs/handlers").handlers;
let jobNames: typeof import("@/server/jobs/names").jobNames;
let gen: typeof import("@/server/generation");
let ai: typeof import("@/server/ai");
let mock: typeof import("@/server/ai/mock");
let h: typeof Helpers;

beforeAll(async () => {
  if (!hasDb) return;
  ({ db } = await import("@/server/db"));
  ({ credits } = await import("@/server/credits"));
  ({ loadOrgContext } = await import("@/server/org-context"));
  ({ projectRepo } = await import("@/server/projects"));
  ({ assetRepo } = await import("@/server/assets/service"));
  ({ getStorage } = await import("@/server/storage"));
  ({ handlers } = await import("@/server/jobs/handlers"));
  ({ jobNames } = await import("@/server/jobs/names"));
  gen = await import("@/server/generation");
  ai = await import("@/server/ai");
  mock = await import("@/server/ai/mock");
  h = await import("./helpers");
});

afterEach(() => {
  if (hasDb) ai.setAiForTests(null);
});

/** A photo with clear structure (window, door, floor line), so the geometry check applies. */
async function structuredPhoto() {
  const svg = `<svg width="1600" height="1200" xmlns="http://www.w3.org/2000/svg">
    <rect width="100%" height="100%" fill="#d8d2c6"/><rect y="840" width="100%" height="360" fill="#8a8274"/>
    <rect x="260" y="240" width="420" height="400" fill="#eef4f8" stroke="#333" stroke-width="12"/>
    <rect x="1040" y="340" width="260" height="500" fill="#6d5844" stroke="#222" stroke-width="10"/></svg>`;
  return sharp(Buffer.from(svg)).jpeg().toBuffer();
}

async function setup(balance = 50, bytes?: Buffer) {
  const user = await h.makeUser();
  const org = await h.makeOrg(user.id);
  await credits.grant(org.id, balance, `test:${org.id}:seed`);
  const ctx = await loadOrgContext(user.id, org.id);
  const project = await projectRepo(ctx).create({ name: "Flat", kind: "single" });
  const body = bytes ?? (await structuredPhoto());
  const { assetId } = await assetRepo(ctx).createUpload({
    unitId: project.units[0]!.id,
    kind: "photo",
    name: "room.jpg",
    type: "image/jpeg",
    size: body.length,
  });
  const asset = await db.asset.findUniqueOrThrow({ where: { id: assetId } });
  await getStorage().put(asset.storageKey, body, "image/jpeg");
  await assetRepo(ctx).completeUpload(assetId);
  await handlers[jobNames.processAsset]({ assetId });
  return { org, ctx, assetId };
}

const waitFor = async (check: () => Promise<boolean>, ms = 15_000) => {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("timeout");
};

const finished = (id: string) => async () =>
  ["done", "failed"].includes((await db.generationJob.findUniqueOrThrow({ where: { id } })).status);

describe.skipIf(!hasDb)("virtual renovation", () => {
  it("a processed photo is analysed (quality hints) and the call is logged", async () => {
    const { assetId } = await setup(10, readFileSync("tests/fixtures/plan.png"));
    await waitFor(async () =>
      Boolean((await db.asset.findUniqueOrThrow({ where: { id: assetId } })).analyzedAt),
    );
    const asset = await db.asset.findUniqueOrThrow({ where: { id: assetId } });
    expect(asset.analysis).toMatchObject({ roomType: "unknown", issues: expect.any(Array) });
    expect(await db.aiUsage.count({ where: { assetId, kind: "vision" } })).toBe(1);
  });

  it("price includes furniture; style and furniture are dropped before the finish stage", async () => {
    const { org, ctx, assetId } = await setup(50);
    const repo = gen.generationRepo(ctx);
    const furnished = await repo.startRenovation({
      assetId,
      variants: 2,
      hd: false,
      furniture: true,
      stage: "finished",
      style: "loft",
    });
    expect(furnished.creditsCharged).toBe(8);
    const shell = await repo.startRenovation({
      assetId,
      variants: 2,
      hd: false,
      furniture: true,
      stage: "white_box",
      style: "loft",
    });
    expect(shell.creditsCharged).toBe(6);
    expect(shell.params).toMatchObject({ furniture: false });
    expect(await credits.balance(org.id)).toBe(36);
    await expect(
      repo.startRenovation({ assetId, variants: 1, stage: "finished", style: "no-such-style" }),
    ).rejects.toMatchObject({ code: "unknown_style" });
    await waitFor(finished(furnished.id));
    await waitFor(finished(shell.id));
  });

  it("keeps the source geometry: the stored result passes the check and the cost log has a line", async () => {
    const { ctx, assetId } = await setup(50);
    const job = await gen
      .generationRepo(ctx)
      .startRenovation({ assetId, variants: 1, stage: "finished", style: "japandi" });
    await waitFor(finished(job.id));
    const done = await db.generationJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(done.status).toBe("done");
    const [image] = gen.resultImages(done) as { geometry: number | null }[];
    expect(image!.geometry).toBeGreaterThan(0.85);
    expect((done.result as { prompt: string }).prompt).toContain("Japandi");
    expect(await db.aiUsage.count({ where: { jobId: job.id, kind: "image_edit" } })).toBe(1);
  });

  it("a result that moves walls and windows is regenerated once for free, then refunded", async () => {
    const { org, ctx, assetId } = await setup(50);
    const broken = await sharp({ create: { width: 1600, height: 1200, channels: 3, background: "#c9b8b0" } })
      .composite([
        {
          input: Buffer.from(
            '<svg width="1600" height="1200"><circle cx="800" cy="600" r="300" fill="#222"/></svg>',
          ),
        },
      ])
      .jpeg()
      .toBuffer();
    let calls = 0;
    ai.setAiForTests({
      vision: mock.mockVision,
      imageEdit: {
        ...mock.mockImageEdit,
        async renovate() {
          calls++;
          return { images: [broken], provider: "test", model: "bad", costUsd: 0 };
        },
      },
    });
    const job = await gen.generationRepo(ctx).startRenovation({ assetId, variants: 1, stage: "white_box" });
    await waitFor(finished(job.id));
    const failed = await db.generationJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(failed.status).toBe("failed");
    expect(failed.error).toBe("geometry_mismatch");
    expect(calls).toBe(2);
    expect(await credits.balance(org.id)).toBe(50);
    expect(await db.aiUsage.count({ where: { jobId: job.id } })).toBe(2);
  });

  it("a bad first result followed by a good one succeeds without extra charge", async () => {
    const { org, ctx, assetId } = await setup(50);
    const blank = await sharp({ create: { width: 1600, height: 1200, channels: 3, background: "#777" } })
      .jpeg()
      .toBuffer();
    let calls = 0;
    ai.setAiForTests({
      vision: mock.mockVision,
      imageEdit: {
        ...mock.mockImageEdit,
        async renovate(request) {
          calls++;
          if (calls === 1) return { images: [blank], provider: "test", model: "flaky", costUsd: 0 };
          return mock.mockImageEdit.renovate(request);
        },
      },
    });
    const job = await gen.generationRepo(ctx).startRenovation({ assetId, variants: 1, stage: "pre_finish" });
    await waitFor(finished(job.id));
    expect((await db.generationJob.findUniqueOrThrow({ where: { id: job.id } })).status).toBe("done");
    expect(calls).toBe(2);
    expect(await credits.balance(org.id)).toBe(47);
  });
});
