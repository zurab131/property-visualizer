import "server-only";
import { z } from "zod";
import { recordAudit } from "@/server/audit";
import { db } from "@/server/db";
import { assertCan, type OrgContext } from "@/server/org-context";

export const projectKinds = ["development", "single"] as const;
export const projectInput = z.object({
  name: z.string().trim().min(1).max(120),
  kind: z.enum(projectKinds).default("development"),
});

/**
 * Project data access, always scoped to the caller's organization.
 * A project of another organization is indistinguishable from a missing one.
 */
export function projectRepo(ctx: OrgContext) {
  const scope = { organizationId: ctx.organizationId };

  return {
    list() {
      assertCan(ctx, "project", "read");
      return db.project.findMany({
        where: scope,
        orderBy: { createdAt: "desc" },
        include: { units: { select: { id: true }, take: 1 }, _count: { select: { units: true } } },
      });
    },

    get(id: string) {
      assertCan(ctx, "project", "read");
      return db.project.findFirst({ where: { ...scope, id } });
    },

    async create(input: unknown) {
      assertCan(ctx, "project", "create");
      const { name, kind } = projectInput.parse(input);
      // A private owner's "project" is one flat: its unit is created right away.
      const project = await db.project.create({
        data: {
          ...scope,
          name,
          kind,
          createdById: ctx.userId,
          units: kind === "single" ? { create: { ...scope, name } } : undefined,
        },
        include: { units: { select: { id: true } } },
      });
      await recordAudit({ ...scope, userId: ctx.userId, action: "project.create", target: project.id });
      return project;
    },

    async remove(id: string) {
      assertCan(ctx, "project", "delete");
      const { count } = await db.project.deleteMany({ where: { ...scope, id } });
      if (count > 0)
        await recordAudit({ ...scope, userId: ctx.userId, action: "project.delete", target: id });
      return count > 0;
    },
  };
}
