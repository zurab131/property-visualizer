import { beforeAll, describe, expect, it } from "vitest";
import type * as Helpers from "./helpers";

// Server modules connect to the database on import, so they load only when one is configured.
const hasDb = Boolean(process.env.TEST_DATABASE_URL);
let exportUserData: typeof import("@/server/account").exportUserData;
let assertUserCanBeDeleted: typeof import("@/server/account").assertUserCanBeDeleted;
let deleteSoleMemberOrganizations: typeof import("@/server/account").deleteSoleMemberOrganizations;
let db: typeof import("@/server/db").db;
let AccessError: typeof import("@/server/org-context").AccessError;
let loadOrgContext: typeof import("@/server/org-context").loadOrgContext;
let projectRepo: typeof import("@/server/projects").projectRepo;
let addMember: typeof Helpers.addMember;
let makeOrg: typeof Helpers.makeOrg;
let makeUser: typeof Helpers.makeUser;

beforeAll(async () => {
  if (!hasDb) return;
  ({ exportUserData, assertUserCanBeDeleted, deleteSoleMemberOrganizations } =
    await import("@/server/account"));
  ({ db } = await import("@/server/db"));
  ({ AccessError, loadOrgContext } = await import("@/server/org-context"));
  ({ projectRepo } = await import("@/server/projects"));
  ({ addMember, makeOrg, makeUser } = await import("./helpers"));
});

describe.skipIf(!hasDb)("organization isolation and roles", () => {
  it("a member of org A cannot see, list or delete projects of org B", async () => {
    const alice = await makeUser("Alice");
    const bob = await makeUser("Bob");
    const orgA = await makeOrg(alice.id);
    const orgB = await makeOrg(bob.id);
    const ctxA = await loadOrgContext(alice.id, orgA.id);
    const ctxB = await loadOrgContext(bob.id, orgB.id);

    const secret = await projectRepo(ctxB).create({ name: "B tower" });

    expect(await projectRepo(ctxA).get(secret.id)).toBeNull();
    expect((await projectRepo(ctxA).list()).map((p) => p.id)).not.toContain(secret.id);
    expect(await projectRepo(ctxA).remove(secret.id)).toBe(false);
    expect(await db.project.findUnique({ where: { id: secret.id } })).not.toBeNull();
  });

  it("a user cannot act in an organization they do not belong to", async () => {
    const alice = await makeUser();
    const bob = await makeUser();
    const orgB = await makeOrg(bob.id);
    await expect(loadOrgContext(alice.id, orgB.id)).rejects.toMatchObject({ code: "NO_ORGANIZATION" });
  });

  it("a viewer can read but not create projects", async () => {
    const owner = await makeUser();
    const viewer = await makeUser();
    const org = await makeOrg(owner.id);
    await addMember(org.id, viewer.id, "viewer");
    await projectRepo(await loadOrgContext(owner.id, org.id)).create({ name: "Visible" });

    const ctx = await loadOrgContext(viewer.id, org.id);
    expect(await projectRepo(ctx).list()).toHaveLength(1);
    await expect(projectRepo(ctx).create({ name: "Nope" })).rejects.toBeInstanceOf(AccessError);
    await expect(projectRepo(ctx).create({ name: "Nope" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("project writes are audited", async () => {
    const owner = await makeUser();
    const org = await makeOrg(owner.id);
    const project = await projectRepo(await loadOrgContext(owner.id, org.id)).create({ name: "Audited" });
    const log = await db.auditLog.findFirst({ where: { organizationId: org.id, target: project.id } });
    expect(log?.action).toBe("project.create");
  });
});

describe.skipIf(!hasDb)("GDPR: export and deletion", () => {
  it("export contains the user's data and no secrets", async () => {
    const user = await makeUser("Exporter");
    await db.account.create({
      data: {
        id: crypto.randomUUID(),
        accountId: user.id,
        providerId: "credential",
        userId: user.id,
        password: "HASH-MUST-NOT-LEAK",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    const org = await makeOrg(user.id);
    const data = await exportUserData(user.id);
    const json = JSON.stringify(data);
    expect(data.user.email).toBe(user.email);
    expect(data.user.members[0]?.organization.id).toBe(org.id);
    expect(json).not.toContain("HASH-MUST-NOT-LEAK");
    expect(json).not.toMatch(/"(password|token|accessToken|refreshToken)"/);
  });

  it("an owner of a shared organization must transfer ownership first", async () => {
    const owner = await makeUser();
    const org = await makeOrg(owner.id);
    await addMember(org.id, (await makeUser()).id, "editor");
    await expect(assertUserCanBeDeleted(owner.id)).rejects.toThrow("TRANSFER_OWNERSHIP_FIRST");
  });

  it("deleting a sole member removes their organizations and projects", async () => {
    const solo = await makeUser();
    const org = await makeOrg(solo.id);
    await projectRepo(await loadOrgContext(solo.id, org.id)).create({ name: "Mine" });
    await assertUserCanBeDeleted(solo.id);
    await deleteSoleMemberOrganizations(solo.id);
    expect(await db.organization.findUnique({ where: { id: org.id } })).toBeNull();
    expect(await db.project.count({ where: { organizationId: org.id } })).toBe(0);
  });
});
