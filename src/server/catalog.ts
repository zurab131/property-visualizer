import "server-only";
import { z } from "zod";
import { roomTypes } from "@/config/uploads";
import { recordAudit } from "@/server/audit";
import { db } from "@/server/db";
import { assertCan, type OrgContext } from "@/server/org-context";

const name = z.string().trim().min(1).max(120);

export const buildingInput = z.object({ projectId: z.string().min(1), name });
export const floorsInput = z
  .object({
    buildingId: z.string().min(1),
    from: z.coerce.number().int().min(-10).max(200),
    to: z.coerce.number().int().min(-10).max(200),
  })
  .refine((v) => v.to >= v.from && v.to - v.from < 100, { message: "range" });
export const unitInput = z.object({ floorId: z.string().min(1), name });
export const roomInput = z.object({ unitId: z.string().min(1), name, type: z.enum(roomTypes) });

/**
 * Residential complex → building → floor → unit → room, always scoped to the caller's organization.
 * Objects of other organizations behave as missing (null / "not found"), never as "forbidden".
 */
export function catalogRepo(ctx: OrgContext) {
  const scope = { organizationId: ctx.organizationId };
  const audit = (action: string, target: string) =>
    recordAudit({ ...scope, userId: ctx.userId, action, target });

  return {
    async projectTree(projectId: string) {
      assertCan(ctx, "project", "read");
      return db.project.findFirst({
        where: { ...scope, id: projectId },
        include: {
          buildings: {
            orderBy: [{ position: "asc" }, { createdAt: "asc" }],
            include: {
              floors: {
                orderBy: { level: "asc" },
                include: {
                  units: { orderBy: { name: "asc" }, include: { _count: { select: { assets: true } } } },
                },
              },
            },
          },
          units: { where: { buildingId: null }, orderBy: { createdAt: "asc" } },
        },
      });
    },

    async createBuilding(input: unknown) {
      assertCan(ctx, "project", "update");
      const data = buildingInput.parse(input);
      const project = await db.project.findFirst({
        where: { ...scope, id: data.projectId, kind: "development" },
      });
      if (!project) return null;
      const position = await db.building.count({ where: { ...scope, projectId: project.id } });
      const building = await db.building.create({
        data: { ...scope, projectId: project.id, name: data.name, position },
      });
      await audit("building.create", building.id);
      return building;
    },

    /** Adds the missing floors in a range; existing ones are kept. */
    async createFloors(input: unknown) {
      assertCan(ctx, "project", "update");
      const data = floorsInput.parse(input);
      const building = await db.building.findFirst({ where: { ...scope, id: data.buildingId } });
      if (!building) return null;
      const levels = Array.from({ length: data.to - data.from + 1 }, (_, i) => data.from + i);
      const { count } = await db.floor.createMany({
        data: levels.map((level) => ({ ...scope, buildingId: building.id, level })),
        skipDuplicates: true,
      });
      await audit("floor.create", building.id);
      return count;
    },

    async createUnit(input: unknown) {
      assertCan(ctx, "project", "update");
      const data = unitInput.parse(input);
      const floor = await db.floor.findFirst({
        where: { ...scope, id: data.floorId },
        include: { building: true },
      });
      if (!floor) return null;
      const unit = await db.unit.create({
        data: {
          ...scope,
          projectId: floor.building.projectId,
          buildingId: floor.buildingId,
          floorId: floor.id,
          name: data.name,
        },
      });
      await audit("unit.create", unit.id);
      return unit;
    },

    async unit(unitId: string) {
      assertCan(ctx, "project", "read");
      return db.unit.findFirst({
        where: { ...scope, id: unitId },
        include: {
          project: { select: { id: true, name: true, kind: true } },
          building: { select: { id: true, name: true } },
          floor: { select: { id: true, level: true } },
          rooms: { orderBy: [{ position: "asc" }, { createdAt: "asc" }] },
        },
      });
    },

    async createRoom(input: unknown) {
      assertCan(ctx, "project", "update");
      const data = roomInput.parse(input);
      const unit = await db.unit.findFirst({ where: { ...scope, id: data.unitId } });
      if (!unit) return null;
      const position = await db.room.count({ where: { ...scope, unitId: unit.id } });
      const room = await db.room.create({
        data: { ...scope, unitId: unit.id, name: data.name, type: data.type, position },
      });
      await audit("room.create", room.id);
      return room;
    },
  };
}
