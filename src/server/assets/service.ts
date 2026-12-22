import "server-only";
import { z } from "zod";
import { assetKinds, checkDeclaredFile, MAX_ASSETS_PER_UNIT, uploadRules } from "@/config/uploads";
import { recordAudit } from "@/server/audit";
import { db } from "@/server/db";
import { assertCan, type OrgContext } from "@/server/org-context";
import { getStorage } from "@/server/storage";

export const createUploadInput = z.object({
  unitId: z.string().min(1),
  roomId: z.string().min(1).nullish(),
  kind: z.enum(assetKinds),
  name: z.string().trim().min(1).max(255),
  type: z.string().max(100),
  size: z.number().int().nonnegative(),
});

export class UploadError extends Error {
  constructor(public readonly code: string) {
    super(code);
  }
}

const assetSelect = {
  id: true,
  kind: true,
  status: true,
  error: true,
  originalName: true,
  roomId: true,
  width: true,
  height: true,
  hadGps: true,
  analysis: true,
  mimeType: true,
  createdAt: true,
} as const;

/** Assets (photos, plans) of the caller's organization. */
export function assetRepo(ctx: OrgContext) {
  const scope = { organizationId: ctx.organizationId };
  const storage = getStorage();

  return {
    list(unitId: string) {
      assertCan(ctx, "project", "read");
      return db.asset.findMany({
        where: { ...scope, unitId, status: { not: "pending_upload" } },
        orderBy: { createdAt: "asc" },
        select: assetSelect,
      });
    },

    async get(assetId: string) {
      assertCan(ctx, "project", "read");
      return db.asset.findFirst({ where: { ...scope, id: assetId }, include: { variants: true } });
    },

    /** Step 1: register the file and get a short-lived direct upload URL. */
    async createUpload(input: unknown) {
      assertCan(ctx, "project", "update");
      const data = createUploadInput.parse(input);
      const problem = checkDeclaredFile(data.kind, data);
      if (problem) throw new UploadError(problem);

      const unit = await db.unit.findFirst({ where: { ...scope, id: data.unitId }, select: { id: true } });
      if (!unit) throw new UploadError("not_found");
      if (data.roomId) {
        const room = await db.room.findFirst({ where: { ...scope, id: data.roomId, unitId: unit.id } });
        if (!room) throw new UploadError("not_found");
      }
      const count = await db.asset.count({ where: { ...scope, unitId: unit.id } });
      if (count >= MAX_ASSETS_PER_UNIT) throw new UploadError("too_many_files");

      const contentType = data.type || "application/octet-stream";
      const asset = await db.asset.create({
        data: {
          ...scope,
          unitId: unit.id,
          roomId: data.roomId ?? null,
          kind: data.kind,
          originalName: data.name,
          declaredType: contentType,
          declaredSize: data.size,
          // Placeholder until the id is known; replaced right below.
          storageKey: "pending",
          uploadedById: ctx.userId,
        },
        select: { id: true },
      });
      const storageKey = `org/${ctx.organizationId}/assets/${asset.id}/original`;
      await db.asset.update({ where: { id: asset.id }, data: { storageKey } });
      const upload = await storage.presignPut(storageKey, contentType);
      return { assetId: asset.id, upload };
    },

    /** Step 2: the browser finished uploading; verify the stored object and queue processing. */
    async completeUpload(assetId: string) {
      assertCan(ctx, "project", "update");
      const asset = await db.asset.findFirst({ where: { ...scope, id: assetId, status: "pending_upload" } });
      if (!asset) throw new UploadError("not_found");
      const size = await storage.head(asset.storageKey);
      if (size === null) throw new UploadError("not_uploaded");
      const max = uploadRules[asset.kind as keyof typeof uploadRules].maxBytes;
      if (size > max || size === 0) {
        await storage.delete([asset.storageKey]);
        await db.asset.update({
          where: { id: asset.id },
          data: { status: "rejected", error: size === 0 ? "empty" : "too_large", size },
        });
        return { id: asset.id, status: "rejected" as const };
      }
      await db.asset.update({ where: { id: asset.id }, data: { status: "processing", size } });
      await recordAudit({ ...scope, userId: ctx.userId, action: "asset.upload", target: asset.id });
      return { id: asset.id, status: "processing" as const };
    },

    async assignRoom(assetId: string, roomId: string | null) {
      assertCan(ctx, "project", "update");
      const asset = await db.asset.findFirst({ where: { ...scope, id: assetId } });
      if (!asset) return null;
      if (roomId) {
        const room = await db.room.findFirst({ where: { ...scope, id: roomId, unitId: asset.unitId } });
        if (!room) return null;
      }
      return db.asset.update({ where: { id: asset.id }, data: { roomId }, select: assetSelect });
    },

    async remove(assetId: string) {
      assertCan(ctx, "project", "update");
      const asset = await db.asset.findFirst({
        where: { ...scope, id: assetId },
        include: { variants: true },
      });
      if (!asset) return false;
      await storage.delete([asset.storageKey, ...asset.variants.map((v) => v.storageKey)]);
      await db.asset.delete({ where: { id: asset.id } });
      await recordAudit({ ...scope, userId: ctx.userId, action: "asset.delete", target: asset.id });
      return true;
    },
  };
}

export type AssetListItem = Awaited<ReturnType<ReturnType<typeof assetRepo>["list"]>>[number];
