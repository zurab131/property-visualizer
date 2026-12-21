import "server-only";
import { z } from "zod";
import { recordAudit } from "@/server/audit";
import { db } from "@/server/db";
import { assertCan, type OrgContext } from "@/server/org-context";

export const projectInput = z.object({ name: z.string().trim().min(1).max(120) });

/**
 * Project data access, always scoped to the caller's organization.
 * A project of another organization is indistinguishable from a missing one.
 */
export function projectRepo(ctx: OrgContext) {
  const scope = { organizationId: ctx.organizationId };

  return {
    list() {
      assertCan(ctx, "project", "read");
      return db.project.findMany({ where: scope, orderBy: { createdAt: "desc" } });
    },

    get(id: string) {
      assertCan(ctx, "project", "read");
      return db.project.findFirst({ where: { ...scope, id } });
    },

    async create(input: unknown) {
      assertCan(ctx, "project", "create");
      const { name } = projectInput.parse(input);
      const project = await db.project.create({ data: { ...scope, name, createdById: ctx.userId } });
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
