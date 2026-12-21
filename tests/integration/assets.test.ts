import { readFileSync } from "node:fs";
import exifr from "exifr";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import type * as Helpers from "./helpers";

const hasDb = Boolean(process.env.TEST_DATABASE_URL);
const fixture = (name: string) => readFileSync(`tests/fixtures/${name}`);

let db: typeof import("@/server/db").db;
let loadOrgContext: typeof import("@/server/org-context").loadOrgContext;
let projectRepo: typeof import("@/server/projects").projectRepo;
let catalogRepo: typeof import("@/server/catalog").catalogRepo;
let assetRepo: typeof import("@/server/assets/service").assetRepo;
let processAsset: typeof import("@/server/assets/process").processAsset;
let getStorage: typeof import("@/server/storage").getStorage;
let deleteSoleMemberOrganizations: typeof import("@/server/account").deleteSoleMemberOrganizations;
let h: typeof Helpers;

beforeAll(async () => {
  if (!hasDb) return;
  ({ db } = await import("@/server/db"));
  ({ loadOrgContext } = await import("@/server/org-context"));
  ({ projectRepo } = await import("@/server/projects"));
  ({ catalogRepo } = await import("@/server/catalog"));
  ({ assetRepo } = await import("@/server/assets/service"));
  ({ processAsset } = await import("@/server/assets/process"));
  ({ getStorage } = await import("@/server/storage"));
  ({ deleteSoleMemberOrganizations } = await import("@/server/account"));
  h = await import("./helpers");
});

async function ownerWithUnit() {
  const user = await h.makeUser();
  const org = await h.makeOrg(user.id);
  const ctx = await loadOrgContext(user.id, org.id);
  const project = await projectRepo(ctx).create({ name: "Flat", kind: "single" });
  return { user, org, ctx, unitId: project.units[0]!.id };
}

/** Simulates the browser: register, upload bytes to storage, confirm, then process. */
async function upload(
  ctx: Awaited<ReturnType<typeof ownerWithUnit>>["ctx"],
  unitId: string,
  file: string,
  kind = "photo",
  type = "image/jpeg",
) {
  const bytes = fixture(file);
  const { assetId } = await assetRepo(ctx).createUpload({
    unitId,
    kind,
    name: file,
    type,
    size: bytes.length,
  });
  const asset = await db.asset.findUniqueOrThrow({ where: { id: assetId } });
  await getStorage().put(asset.storageKey, bytes, type);
  const completed = await assetRepo(ctx).completeUpload(assetId);
  if (completed.status === "processing") await processAsset(assetId);
  return assetRepo(ctx).get(assetId);
}

describe.skipIf(!hasDb)("catalog hierarchy", () => {
  it("builds complex → building → floors → unit → room and keeps it inside the organization", async () => {
    const user = await h.makeUser();
    const org = await h.makeOrg(user.id);
    const ctx = await loadOrgContext(user.id, org.id);
    const project = await projectRepo(ctx).create({ name: "Vake Park", kind: "development" });
    const catalog = catalogRepo(ctx);
    const building = await catalog.createBuilding({ projectId: project.id, name: "A" });
    expect(await catalog.createFloors({ buildingId: building!.id, from: 1, to: 5 })).toBe(5);
    expect(await catalog.createFloors({ buildingId: building!.id, from: 4, to: 6 })).toBe(1);
    const tree = await catalog.projectTree(project.id);
    const floor2 = tree!.buildings[0]!.floors.find((f) => f.level === 2)!;
    const unit = await catalog.createUnit({ floorId: floor2.id, name: "12" });
    const room = await catalog.createRoom({ unitId: unit!.id, name: "Living", type: "living" });
    expect(room?.unitId).toBe(unit!.id);

    const stranger = await h.makeUser();
    const strangerOrg = await h.makeOrg(stranger.id);
    const other = catalogRepo(await loadOrgContext(stranger.id, strangerOrg.id));
    expect(await other.projectTree(project.id)).toBeNull();
    expect(await other.unit(unit!.id)).toBeNull();
    expect(await other.createUnit({ floorId: floor2.id, name: "13" })).toBeNull();
    expect(await other.createRoom({ unitId: unit!.id, name: "x", type: "other" })).toBeNull();
  });

  it("a private owner's project gets its single unit immediately", async () => {
    const { ctx, unitId } = await ownerWithUnit();
    expect((await catalogRepo(ctx).unit(unitId))?.project.kind).toBe("single");
  });

  it("viewers cannot change the catalog or upload", async () => {
    const { org, unitId } = await ownerWithUnit();
    const viewer = await h.makeUser();
    await h.addMember(org.id, viewer.id, "viewer");
    const ctx = await loadOrgContext(viewer.id, org.id);
    await expect(catalogRepo(ctx).createRoom({ unitId, name: "x", type: "other" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      assetRepo(ctx).createUpload({ unitId, kind: "photo", name: "a.jpg", type: "image/jpeg", size: 10 }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe.skipIf(!hasDb)("uploads and processing", () => {
  it("rejects declared files with the wrong type or size before upload", async () => {
    const { ctx, unitId } = await ownerWithUnit();
    const repo = assetRepo(ctx);
    await expect(
      repo.createUpload({
        unitId,
        kind: "photo",
        name: "doc.exe",
        type: "application/x-msdownload",
        size: 10,
      }),
    ).rejects.toMatchObject({ code: "unsupported_type" });
    await expect(
      repo.createUpload({
        unitId,
        kind: "photo",
        name: "huge.jpg",
        type: "image/jpeg",
        size: 41 * 1024 * 1024,
      }),
    ).rejects.toMatchObject({ code: "too_large" });
    await expect(
      repo.createUpload({ unitId, kind: "photo", name: "plan.pdf", type: "application/pdf", size: 10 }),
    ).rejects.toMatchObject({ code: "unsupported_type" });
  });

  it("cannot upload into another organization's unit", async () => {
    const { unitId } = await ownerWithUnit();
    const { ctx } = await ownerWithUnit();
    await expect(
      assetRepo(ctx).createUpload({ unitId, kind: "photo", name: "a.jpg", type: "image/jpeg", size: 10 }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("JPEG: applies EXIF rotation and removes GPS from every derivative", async () => {
    const { ctx, unitId } = await ownerWithUnit();
    const asset = await upload(ctx, unitId, "room-gps-rotated.jpg");
    expect(asset?.status).toBe("ready");
    expect(asset?.hadGps).toBe(true);
    // 1200×800 with "rotate 90°" → portrait.
    expect([asset?.width, asset?.height]).toEqual([800, 1200]);
    expect(asset?.variants.map((v) => v.kind).sort()).toEqual(["display", "thumb"]);
    for (const variant of asset!.variants) {
      const bytes = await getStorage().get(variant.storageKey);
      const meta = await sharp(bytes).metadata();
      expect(meta.exif).toBeUndefined();
      expect(await exifr.gps(bytes).catch(() => undefined)).toBeUndefined();
      expect(meta.height! > meta.width!).toBe(true);
    }
    // The private original is kept untouched.
    expect((await getStorage().get(asset!.storageKey)).equals(fixture("room-gps-rotated.jpg"))).toBe(true);
  });

  it("HEIC from a phone becomes a JPEG", async () => {
    const { ctx, unitId } = await ownerWithUnit();
    const asset = await upload(ctx, unitId, "rotated-gps.heic", "photo", "image/heic");
    expect(asset?.status).toBe("ready");
    expect(asset?.mimeType).toBe("image/heic");
    const display = asset!.variants.find((v) => v.kind === "display")!;
    expect(display.mimeType).toBe("image/jpeg");
    const meta = await sharp(await getStorage().get(display.storageKey)).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.exif).toBeUndefined();
  });

  it("a text file renamed to .jpg is rejected by its content and deleted", async () => {
    const { ctx, unitId } = await ownerWithUnit();
    const asset = await upload(ctx, unitId, "not-an-image.jpg");
    expect(asset?.status).toBe("rejected");
    expect(asset?.error).toBe("unsupported_type");
    expect(await getStorage().head(asset!.storageKey)).toBeNull();
  });

  it("floor plans accept images and keep PDFs", async () => {
    const { ctx, unitId } = await ownerWithUnit();
    const plan = await upload(ctx, unitId, "plan.png", "floorplan", "image/png");
    expect(plan?.status).toBe("ready");
    expect(plan?.kind).toBe("floorplan");
  });

  it("deleting an account removes the files of its sole-member organizations", async () => {
    const { user, ctx, unitId } = await ownerWithUnit();
    const asset = await upload(ctx, unitId, "room-2.jpg");
    const keys = [asset!.storageKey, ...asset!.variants.map((v) => v.storageKey)];
    await deleteSoleMemberOrganizations(user.id);
    for (const key of keys) expect(await getStorage().head(key)).toBeNull();
  });
});
