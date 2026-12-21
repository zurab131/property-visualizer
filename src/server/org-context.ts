import "server-only";
import { headers } from "next/headers";
import { auth } from "@/server/auth";
import { db } from "@/server/db";
import { can, isOrgRole, type OrgRole, type statement } from "@/server/permissions";

export class AccessError extends Error {
  constructor(public readonly code: "UNAUTHENTICATED" | "NO_ORGANIZATION" | "FORBIDDEN") {
    super(code);
  }
}

/** Who is acting and in which organization. Every data access goes through one of these. */
export interface OrgContext {
  userId: string;
  organizationId: string;
  role: OrgRole;
}

export async function getSession() {
  return auth.api.getSession({ headers: await headers() });
}

export async function loadOrgContext(userId: string, organizationId: string | null | undefined) {
  if (!organizationId) throw new AccessError("NO_ORGANIZATION");
  const member = await db.member.findFirst({ where: { userId, organizationId }, select: { role: true } });
  if (!member || !isOrgRole(member.role)) throw new AccessError("NO_ORGANIZATION");
  return { userId, organizationId, role: member.role } satisfies OrgContext;
}

export async function requireOrgContext(): Promise<OrgContext> {
  const session = await getSession();
  if (!session) throw new AccessError("UNAUTHENTICATED");
  return loadOrgContext(session.user.id, session.session.activeOrganizationId);
}

export function assertCan<R extends keyof typeof statement>(
  ctx: OrgContext,
  resource: R,
  action: (typeof statement)[R][number],
) {
  if (!can(ctx.role, resource, action)) throw new AccessError("FORBIDDEN");
}
