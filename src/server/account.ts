import "server-only";
import { APIError } from "better-auth/api";
import { db } from "@/server/db";
import { recordAudit } from "@/server/audit";
import { getStorage } from "@/server/storage";

/** Owners of organizations with other members must hand over ownership before deleting their account. */
export async function assertUserCanBeDeleted(userId: string) {
  const owned = await db.member.findMany({
    where: { userId, role: "owner" },
    select: { organizationId: true, organization: { select: { _count: { select: { members: true } } } } },
  });
  const blocking = owned.filter((m) => m.organization._count.members > 1);
  if (blocking.length > 0) {
    throw new APIError("BAD_REQUEST", { message: "TRANSFER_OWNERSHIP_FIRST" });
  }
}

/** Deletes organizations (and their data) where the user is the only member. */
export async function deleteSoleMemberOrganizations(userId: string) {
  const memberships = await db.member.findMany({
    where: { userId },
    select: { organizationId: true, organization: { select: { _count: { select: { members: true } } } } },
  });
  const soleIds = memberships.filter((m) => m.organization._count.members === 1).map((m) => m.organizationId);
  if (soleIds.length > 0) {
    // Files first: the database rows that point to them disappear with the organizations.
    const assets = await db.asset.findMany({
      where: { organizationId: { in: soleIds } },
      select: { storageKey: true, variants: { select: { storageKey: true } } },
    });
    const keys = assets.flatMap((a) => [a.storageKey, ...a.variants.map((v) => v.storageKey)]);
    for (let i = 0; i < keys.length; i += 1000) await getStorage().delete(keys.slice(i, i + 1000));
    await db.organization.deleteMany({ where: { id: { in: soleIds } } });
  }
  await recordAudit({ userId, action: "account.delete", meta: { deletedOrganizations: soleIds.length } });
}

/** GDPR data export: everything we store about the user, without secrets (password hashes, tokens). */
export async function exportUserData(userId: string) {
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      emailVerified: true,
      image: true,
      locale: true,
      consentVersion: true,
      consentAt: true,
      createdAt: true,
      updatedAt: true,
      accounts: { select: { providerId: true, createdAt: true } },
      sessions: { select: { createdAt: true, expiresAt: true, ipAddress: true, userAgent: true } },
      members: {
        select: {
          role: true,
          createdAt: true,
          organization: { select: { id: true, name: true, country: true, createdAt: true } },
        },
      },
      projects: { select: { id: true, name: true, organizationId: true, createdAt: true } },
    },
  });
  const auditLog = await db.auditLog.findMany({
    where: { userId },
    select: { action: true, target: true, createdAt: true, organizationId: true },
    orderBy: { createdAt: "asc" },
  });
  await recordAudit({ userId, action: "account.export" });
  return { exportedAt: new Date().toISOString(), user, auditLog };
}
