import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import type * as Helpers from "./helpers";

const hasDb = Boolean(process.env.TEST_DATABASE_URL);

let db: typeof import("@/server/db").db;
let loadOrgContext: typeof import("@/server/org-context").loadOrgContext;
let projectRepo: typeof import("@/server/projects").projectRepo;
let tours: typeof import("@/server/tours/service");
let pub: typeof import("@/server/tours/public");
let h: typeof Helpers;

beforeAll(async () => {
  if (!hasDb) return;
  ({ db } = await import("@/server/db"));
  ({ loadOrgContext } = await import("@/server/org-context"));
  ({ projectRepo } = await import("@/server/projects"));
  tours = await import("@/server/tours/service");
  pub = await import("@/server/tours/public");
  h = await import("./helpers");
});

// Random addresses: the rate limit counts leads in the shared test database across runs.
const nextIp = () => `10.${Array.from({ length: 3 }, () => Math.floor(Math.random() * 250)).join(".")}`;

async function setup({ publish = true } = {}) {
  const user = await h.makeUser("Owner");
  const org = await h.makeOrg(user.id);
  const ctx = await loadOrgContext(user.id, org.id);
  const project = await projectRepo(ctx).create({ name: "Vake flat", kind: "single" });
  const unitId = project.units[0]!.id;
  const repo = tours.tourRepo(ctx);
  const { tour } = await repo.create(unitId);
  if (publish) await repo.update(tour!.id, { published: true });
  const view = (await repo.forUnit(unitId)).tour!;
  return { user, org, ctx, unitId, repo, tour: view };
}

const lead = (over: Record<string, unknown> = {}) => ({
  name: "Giorgi",
  phone: "577 00 11 22",
  comment: "Call after 6",
  consent: true,
  locale: "en",
  elapsedMs: 8000,
  ...over,
});

describe.skipIf(!hasDb)("public tours and leads", () => {
  it("a new tour is a draft with starter packages; only published tours are public", async () => {
    const { repo, tour, ctx, unitId } = await setup({ publish: false });
    expect(tour.published).toBe(false);
    expect(tour.slug).toMatch(/^[a-z0-9]{10}$/);
    expect(tour.currency).toBe("GEL");
    expect(tour.packages.map((p) => p.stage)).toEqual(["white_box", "finished"]);
    expect(tour.packages[0]!.name).toBe("White box");
    expect(await pub.loadPublicTour(tour.slug, "en")).toBeNull();
    // Creating twice returns the same tour.
    expect((await repo.create(unitId)).tour!.id).toBe(tour.id);

    await repo.update(tour.id, {
      published: true,
      contactPhone: "599 12 34 56",
      price: 99000,
      showPrice: false,
    });
    const open = await pub.loadPublicTour(tour.slug, "en");
    expect(open?.contacts.phone).toBe("+995599123456");
    expect(open?.facts.price).toBeNull(); // hidden unless showPrice
    expect(open?.entitlements.watermark).toBe(true);
    expect(
      await db.auditLog.count({ where: { organizationId: ctx.organizationId, action: "tour.publish" } }),
    ).toBe(1);
    await expect(repo.update(tour.id, { contactPhone: "call me" })).rejects.toMatchObject({
      code: "invalid_phone",
    });
  });

  it("packages: add, edit, reorder, delete; a viewer cannot change them; other orgs cannot see them", async () => {
    const { repo, tour, org } = await setup();
    const added = await repo.addPackage(tour.id, {
      name: "Loft",
      stage: "finished",
      style: "loft",
      price: 18500,
    });
    expect(added.packages).toHaveLength(3);
    const loft = added.packages[2]!;
    expect(loft.price).toBe(18500);
    await expect(
      repo.addPackage(tour.id, { name: "X", stage: "finished", style: "nope" }),
    ).rejects.toMatchObject({
      code: "unknown_style",
    });
    // Before the finish stage there is no style or furniture.
    const shell = await repo.updatePackage(tour.id, loft.id, {
      name: "Loft",
      stage: "pre_finish",
      style: "loft",
      furniture: true,
    });
    expect(shell.packages[2]).toMatchObject({ stage: "pre_finish", style: null, furniture: false });
    const ids = shell.packages.map((p) => p.id).reverse();
    expect((await repo.reorder(tour.id, ids)).packages.map((p) => p.id)).toEqual(ids);
    expect((await repo.removePackage(tour.id, loft.id)).packages).toHaveLength(2);

    const viewer = await h.makeUser("Viewer");
    await h.addMember(org.id, viewer.id, "viewer");
    const vctx = await loadOrgContext(viewer.id, org.id);
    await expect(
      tours.tourRepo(vctx).addPackage(tour.id, { name: "Y", stage: "white_box" }),
    ).rejects.toThrow();
    // The viewer role still sees leads.
    await expect(tours.leadRepo(vctx).list()).resolves.toEqual([]);

    const other = await setup();
    await expect(other.repo.update(tour.id, { published: false })).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("a lead carries the chosen variant and a re-encoded snapshot; the team is emailed", async () => {
    const { tour, ctx, user, unitId } = await setup();
    const turnkey = tour.packages[1]!;
    const png = await sharp({ create: { width: 2400, height: 1600, channels: 3, background: "#c9a97c" } })
      .png()
      .toBuffer();
    const created = await pub.createLead(
      tour.slug,
      lead({
        packageId: turnkey.id,
        snapshot: `data:image/png;base64,${png.toString("base64")}`,
        session: "abcdefghijkl1",
      }),
      nextIp(),
      "https://app.example.test",
    );
    const row = await db.lead.findUniqueOrThrow({ where: { id: created.id } });
    expect(row).toMatchObject({
      phone: "+995577001122",
      packageId: turnkey.id,
      unitId,
      consentVersion: expect.any(String),
    });
    expect(row.ipHash).toMatch(/^[0-9a-f]{32}$/);
    expect(row.variant).toMatchObject({
      packageName: turnkey.name,
      stage: "finished",
      style: turnkey.style,
      currency: "GEL",
    });
    const { getStorage } = await import("@/server/storage");
    const stored = await getStorage().get(row.snapshotKey!);
    const meta = await sharp(stored).metadata();
    expect(meta).toMatchObject({ format: "jpeg", width: 1280 });

    const mail = await db.devMail.findFirstOrThrow({
      where: { to: user.email },
      orderBy: { createdAt: "desc" },
    });
    expect(mail.subject).toBe("New request: Vake flat");
    expect(mail.text).toContain(turnkey.name);
    expect(mail.text).toContain("+995 577 00 11 22");
    expect(mail.text).toContain("https://app.example.test/en/app/leads");

    const listed = await tours.leadRepo(ctx).list();
    expect(listed[0]?.id).toBe(created.id);
    await tours.leadRepo(ctx).setStatus(created.id, { status: "contacted" });
    expect((await db.lead.findUniqueOrThrow({ where: { id: created.id } })).status).toBe("contacted");
  });

  it("antispam: honeypot, instant posts, bad phones, no consent and floods are refused", async () => {
    const { tour } = await setup();
    const post = (over: Record<string, unknown>, ip = nextIp()) =>
      pub.createLead(tour.slug, lead(over), ip, "");
    await expect(post({ website: "http://spam" })).rejects.toMatchObject({ code: "spam" });
    await expect(post({ elapsedMs: 300 })).rejects.toMatchObject({ code: "spam" });
    await expect(post({ phone: "not a phone" })).rejects.toMatchObject({ code: "invalid_phone" });
    await expect(post({ consent: false })).rejects.toThrow();
    const ip = nextIp();
    for (let i = 0; i < 3; i++) await post({}, ip);
    await expect(post({}, ip)).rejects.toMatchObject({ code: "too_many" });
    // A foreign package id is not attached to the lead.
    const other = await setup();
    const l = await post({ packageId: other.tour.packages[0]!.id });
    expect((await db.lead.findUniqueOrThrow({ where: { id: l.id } })).packageId).toBeNull();
  });

  it("analytics: views, time and leads per package; events are capped per page load", async () => {
    const { tour, repo } = await setup();
    const [white, turnkey] = tour.packages;
    await pub.recordEvents(tour.slug, {
      session: "sessionaaaaaa1",
      events: [
        { type: "view", packageId: white!.id },
        { type: "time", packageId: white!.id, value: 30_000 },
        { type: "package", packageId: turnkey!.id },
        { type: "time", packageId: turnkey!.id, value: 90_000 },
      ],
    });
    await pub.recordEvents(tour.slug, {
      session: "sessionbbbbbb2",
      events: [
        { type: "view", packageId: white!.id },
        { type: "package", packageId: "foreign-id" },
      ],
    });
    await pub.createLead(
      tour.slug,
      lead({ packageId: turnkey!.id, session: "sessionaaaaaa1" }),
      nextIp(),
      "",
    );

    const report = await repo.report(tour.id);
    expect(report.views).toBe(2);
    expect(report.leads).toBe(1);
    expect(report.conversion).toBeCloseTo(0.5);
    expect(report.avgTimeMs).toBe(60_000);
    const byId = Object.fromEntries(report.packages.map((p) => [p.id, p]));
    expect(byId[turnkey!.id]).toMatchObject({ selections: 1, viewers: 1, timeMs: 90_000, leads: 1 });
    expect(byId[white!.id]).toMatchObject({ viewers: 2, timeMs: 30_000, leads: 0 });

    const many = Array.from({ length: 25 }, () => ({ type: "mode" as const }));
    let accepted = 0;
    for (let i = 0; i < 20; i++)
      accepted += (await pub.recordEvents(tour.slug, { session: "flooderccccc3", events: many })).accepted;
    expect(accepted).toBe(400);
    await expect(pub.recordEvents(tour.slug, { session: "bad", events: many })).rejects.toThrow();
  });
});
