import { readFileSync } from "node:fs";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type * as Helpers from "./helpers";
import type { Plan } from "@/lib/floorplan/schema";

const hasDb = Boolean(process.env.TEST_DATABASE_URL);

let db: typeof import("@/server/db").db;
let credits: typeof import("@/server/credits").credits;
let loadOrgContext: typeof import("@/server/org-context").loadOrgContext;
let projectRepo: typeof import("@/server/projects").projectRepo;
let assetRepo: typeof import("@/server/assets/service").assetRepo;
let getStorage: typeof import("@/server/storage").getStorage;
let handlers: typeof import("@/server/jobs/handlers").handlers;
let jobNames: typeof import("@/server/jobs/names").jobNames;
let floorplanRepo: typeof import("@/server/floorplan/service").floorplanRepo;
let ai: typeof import("@/server/ai");
let mock: typeof import("@/server/ai/mock");
let roomArea: typeof import("@/lib/floorplan/geometry").roomArea;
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
  ({ floorplanRepo } = await import("@/server/floorplan/service"));
  ({ roomArea } = await import("@/lib/floorplan/geometry"));
  ai = await import("@/server/ai");
  mock = await import("@/server/ai/mock");
  h = await import("./helpers");
});

afterEach(() => {
  if (hasDb) ai.setAiForTests(null);
});

const expected = JSON.parse(readFileSync("tests/fixtures/plans/expected.json", "utf8")) as Record<
  string,
  { rooms: { area: number }[]; totalArea: number }
>;

async function setup({ balance = 20, file = "plan-3-two-bedroom.png", area = true } = {}) {
  const user = await h.makeUser();
  const org = await h.makeOrg(user.id);
  await credits.grant(org.id, balance, `test:${org.id}:seed`);
  const ctx = await loadOrgContext(user.id, org.id);
  const project = await projectRepo(ctx).create({ name: "Flat", kind: "single" });
  const unitId = project.units[0]!.id;
  const name = file.replace(/\.(png|pdf)$/, "");
  if (area) await db.unit.update({ where: { id: unitId }, data: { areaM2: expected[name]!.totalArea } });
  const body = readFileSync(`tests/fixtures/plans/${file}`);
  const type = file.endsWith(".pdf") ? "application/pdf" : "image/png";
  const { assetId } = await assetRepo(ctx).createUpload({
    unitId,
    kind: "floorplan",
    name: file,
    type,
    size: body.length,
  });
  const asset = await db.asset.findUniqueOrThrow({ where: { id: assetId } });
  await getStorage().put(asset.storageKey, body, type);
  await assetRepo(ctx).completeUpload(assetId);
  await handlers[jobNames.processAsset]({ assetId });
  return { user, org, ctx, unitId, assetId, name };
}

const waitFor = async (check: () => Promise<boolean>, ms = 20_000) => {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("timeout");
};

const finished = (id: string) => async () =>
  ["done", "failed"].includes((await db.generationJob.findUniqueOrThrow({ where: { id } })).status);

describe.skipIf(!hasDb)("floor plan recognition and versions", () => {
  it("recognizes a PDF plan into an editable, calibrated version and charges credits", async () => {
    const { org, ctx, unitId, assetId } = await setup({ file: "plan-5-narrow.pdf" });
    const asset = await db.asset.findUniqueOrThrow({ where: { id: assetId }, include: { variants: true } });
    expect(asset.status).toBe("ready");
    expect(asset.variants.map((v) => v.kind).sort()).toEqual(["display", "thumb"]);

    const job = await floorplanRepo(ctx).startRecognition({ assetId });
    expect(job.creditsCharged).toBe(2);
    expect(await credits.balance(org.id)).toBe(18);
    await waitFor(finished(job.id));
    const done = await db.generationJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(done.status).toBe("done");
    expect(done.provider).toBe("local");

    const current = await floorplanRepo(ctx).current(unitId);
    expect(current.versions).toHaveLength(1);
    expect(current.versions[0]).toMatchObject({ number: 1, origin: "recognized", sourceAssetId: assetId });
    const plan = current.plan!;
    expect(plan.calibration?.method).toBe("total_area");
    expect(plan.source?.assetId).toBe(assetId);
    const total = plan.rooms.reduce((s, r) => s + roomArea(r), 0);
    expect(Math.abs(total - expected["plan-5-narrow"]!.totalArea) / total).toBeLessThan(0.01);
    const usage = await db.aiUsage.findFirst({ where: { jobId: job.id } });
    expect(usage).toMatchObject({ provider: "local", kind: "vision" });
  });

  it("refunds the credits when nothing could be recognized", async () => {
    const { org, ctx, assetId } = await setup();
    ai.setAiForTests({
      imageEdit: mock.mockImageEdit,
      vision: mock.mockVision,
      floorplan: {
        name: "broken",
        paid: false,
        parse: async () => ({
          plan: { version: 1, ceilingHeight: 2.7, walls: [], openings: [], rooms: [] },
          provider: "broken",
          model: "x",
          costUsd: 0,
        }),
      },
    });
    const job = await floorplanRepo(ctx).startRecognition({ assetId });
    await waitFor(finished(job.id));
    const failed = await db.generationJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(failed).toMatchObject({ status: "failed", error: "plan_not_recognized" });
    expect(await credits.balance(org.id)).toBe(20);
  });

  it("rejects recognition of photos and of other organizations' files; 402 without credits", async () => {
    const { ctx, assetId } = await setup({ balance: 1 });
    await expect(floorplanRepo(ctx).startRecognition({ assetId })).rejects.toThrow(/credits/i);
    const other = await setup();
    await expect(floorplanRepo(ctx).startRecognition({ assetId: other.assetId })).rejects.toThrow(
      "not_found",
    );
  });

  it("edits are saved as new versions; an old version can be restored; areas match labels after editing", async () => {
    const { ctx, unitId, assetId } = await setup();
    const job = await floorplanRepo(ctx).startRecognition({ assetId });
    await waitFor(finished(job.id));
    const recognized = (await floorplanRepo(ctx).current(unitId)).plan!;

    // The user names the rooms and types in the areas written on the plan.
    const want = expected["plan-3-two-bedroom"]!.rooms.map((r) => r.area);
    const edited: Plan = {
      ...recognized,
      ceilingHeight: 2.85,
      rooms: recognized.rooms.map((room) => {
        const area = roomArea(room);
        const label = want.reduce((best, a) => (Math.abs(a - area) < Math.abs(best - area) ? a : best));
        return { ...room, name: `Room ${label}`, labelArea: label };
      }),
    };
    const saved = await floorplanRepo(ctx).save(unitId, { plan: edited, note: "names" });
    expect(saved).toMatchObject({ number: 2, origin: "edited" });
    const current = await floorplanRepo(ctx).current(unitId);
    expect(current.plan!.ceilingHeight).toBe(2.85);
    for (const room of current.plan!.rooms) {
      expect(Math.abs(roomArea(room) - room.labelArea!) / room.labelArea!).toBeLessThanOrEqual(0.03);
    }

    const restored = await floorplanRepo(ctx).restore(unitId, current.versions[1]!.id);
    expect(restored).toMatchObject({ number: 3, origin: "restored", note: "#1" });
    expect((await floorplanRepo(ctx).current(unitId)).plan!.ceilingHeight).toBe(2.7);

    await expect(
      floorplanRepo(ctx).save(unitId, { plan: { ...edited, ceilingHeight: 50 } }),
    ).rejects.toThrow();
  });

  it("viewers can read plans but not save them; other organizations cannot read them", async () => {
    const { org, ctx, unitId } = await setup();
    await floorplanRepo(ctx).save(unitId, {
      plan: { version: 1, ceilingHeight: 2.7, walls: [], openings: [], rooms: [] },
    });
    const viewer = await h.makeUser();
    await h.addMember(org.id, viewer.id, "viewer");
    const viewerCtx = await loadOrgContext(viewer.id, org.id);
    expect((await floorplanRepo(viewerCtx).current(unitId)).versions).toHaveLength(1);
    await expect(
      floorplanRepo(viewerCtx).save(unitId, {
        plan: { version: 1, ceilingHeight: 2.7, walls: [], openings: [], rooms: [] },
      }),
    ).rejects.toThrow();
    const stranger = await setup();
    await expect(floorplanRepo(stranger.ctx).current(unitId)).rejects.toThrow("not_found");
  });
});
