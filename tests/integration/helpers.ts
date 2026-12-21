import { randomUUID } from "node:crypto";
import { db } from "@/server/db";
import type { OrgRole } from "@/server/permissions";

export async function makeUser(name = "Test") {
  return db.user.create({
    data: { id: randomUUID(), name, email: `${randomUUID()}@example.test`, emailVerified: true },
  });
}

export async function makeOrg(ownerId: string) {
  const id = randomUUID();
  return db.organization.create({
    data: {
      id,
      name: `Org ${id.slice(0, 6)}`,
      slug: `org-${id}`,
      country: "GE",
      billingCurrency: "GEL",
      createdAt: new Date(),
      members: { create: { id: randomUUID(), userId: ownerId, role: "owner", createdAt: new Date() } },
    },
  });
}

export async function addMember(organizationId: string, userId: string, role: OrgRole) {
  return db.member.create({
    data: { id: randomUUID(), organizationId, userId, role, createdAt: new Date() },
  });
}
