import "server-only";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { calibrateByTotalArea } from "@/lib/floorplan/calibrate";
import { planSchema, type Plan } from "@/lib/floorplan/schema";
import { getAi, RetryableAiError } from "@/server/ai";
import { logAiUsage } from "@/server/ai-usage";
import { recordAudit } from "@/server/audit";
import { credits } from "@/server/credits";
import { db } from "@/server/db";
import { GenerationError } from "@/server/generation-error";
import { enqueue } from "@/server/jobs/queue";
import { jobNames } from "@/server/jobs/names";
import { assertCan, type OrgContext } from "@/server/org-context";
import { priceRows } from "@/server/pricing";
import { alertLimitReached, fitsDailyLimit } from "@/server/spend-limit";
import { getStorage } from "@/server/storage";

export const recognizeInput = z.object({ assetId: z.string().min(1) });
export const saveInput = z.object({ plan: planSchema, note: z.string().trim().max(200).optional() });

/** Rough cost of one paid recognition (Gemini, ~1600 px image, structured output). */
const PAID_ESTIMATE_USD = 0.01;

export function floorplanPrice(rows: { option: string; credits: number; version: number }[]) {
  const base = rows.find((r) => r.option === "base");
  if (!base) throw new Error("No active price for floorplan/base");
  return { credits: base.credits, version: base.version };
}

const versionSelect = {
  id: true,
  number: true,
  origin: true,
  note: true,
  sourceAssetId: true,
  createdAt: true,
  createdById: true,
} as const;

export function floorplanRepo(ctx: OrgContext) {
  const scope = { organizationId: ctx.organizationId };
  const unitOf = async (unitId: string) => {
    const unit = await db.unit.findFirst({
      where: { ...scope, id: unitId },
      select: { id: true, areaM2: true },
    });
    if (!unit) throw new GenerationError("not_found");
    return unit;
  };

  return {
    /** Prices, charges and queues recognition of a plan image (credits are refunded on failure). */
    async startRecognition(input: unknown) {
      assertCan(ctx, "project", "update");
      const { assetId } = recognizeInput.parse(input);
      const asset = await db.asset.findFirst({ where: { ...scope, id: assetId } });
      if (!asset) throw new GenerationError("not_found");
      if (asset.status !== "ready" || asset.kind !== "floorplan") throw new GenerationError("not_ready");

      const price = floorplanPrice(await priceRows("floorplan"));
      const parser = getAi().floorplan;
      const estimate = parser.paid ? PAID_ESTIMATE_USD : 0;
      const paused = parser.paid && !(await fitsDailyLimit(estimate));
      const job = await db.$transaction(async (tx) => {
        const created = await tx.generationJob.create({
          data: {
            ...scope,
            assetId: asset.id,
            operation: "floorplan",
            params: { assetId: asset.id },
            status: paused ? "paused" : "queued",
            creditsCharged: price.credits,
            pricingVersion: price.version,
            provider: parser.name,
            paid: parser.paid,
            estimatedCostUsd: new Prisma.Decimal(estimate),
            createdById: ctx.userId,
          },
          select: { id: true, status: true, creditsCharged: true, operation: true },
        });
        await credits.charge(
          { ...scope, amount: price.credits, jobId: created.id, createdById: ctx.userId },
          tx,
        );
        return created;
      });
      await recordAudit({ ...scope, userId: ctx.userId, action: "floorplan.recognize", target: job.id });
      if (paused) await alertLimitReached();
      else await enqueue(jobNames.runGeneration, { jobId: job.id });
      return job;
    },

    /** Current plan (newest version) and the list of versions, newest first. */
    async current(unitId: string) {
      assertCan(ctx, "project", "read");
      const unit = await unitOf(unitId);
      const latest = await db.floorPlanVersion.findFirst({
        where: { ...scope, unitId: unit.id },
        orderBy: { number: "desc" },
      });
      const versions = await db.floorPlanVersion.findMany({
        where: { ...scope, unitId: unit.id },
        orderBy: { number: "desc" },
        take: 50,
        select: versionSelect,
      });
      return {
        unitArea: unit.areaM2 ? Number(unit.areaM2) : null,
        plan: latest ? (latest.data as Plan) : null,
        sourceAssetId: latest?.sourceAssetId ?? null,
        versions,
      };
    },

    async version(unitId: string, versionId: string) {
      assertCan(ctx, "project", "read");
      const found = await db.floorPlanVersion.findFirst({ where: { ...scope, unitId, id: versionId } });
      if (!found) throw new GenerationError("not_found");
      return { ...found, data: found.data as Plan };
    },

    /** Saves the editor's plan as a new version. */
    async save(unitId: string, input: unknown) {
      assertCan(ctx, "project", "update");
      const unit = await unitOf(unitId);
      const { plan, note } = saveInput.parse(input);
      const assetId = plan.source?.assetId;
      if (assetId && !(await db.asset.findFirst({ where: { ...scope, id: assetId, unitId: unit.id } }))) {
        throw new GenerationError("not_found");
      }
      const version = await addVersion({
        organizationId: ctx.organizationId,
        unitId: unit.id,
        plan,
        origin: plan.walls.length || plan.rooms.length ? "edited" : "manual",
        note,
        sourceAssetId: assetId ?? null,
        createdById: ctx.userId,
      });
      await recordAudit({ ...scope, userId: ctx.userId, action: "floorplan.save", target: version.id });
      return version;
    },

    /** Makes an old version current again by copying it as the newest one. */
    async restore(unitId: string, versionId: string) {
      assertCan(ctx, "project", "update");
      const old = await this.version(unitId, versionId);
      return addVersion({
        organizationId: ctx.organizationId,
        unitId,
        plan: old.data,
        origin: "restored",
        note: `#${old.number}`,
        sourceAssetId: old.sourceAssetId,
        createdById: ctx.userId,
      });
    },
  };
}

/** Appends a version with the next number; retries when two saves race for the same number. */
async function addVersion(input: {
  organizationId: string;
  unitId: string;
  plan: Plan;
  origin: string;
  note?: string | null;
  sourceAssetId?: string | null;
  jobId?: string;
  createdById?: string | null;
}) {
  for (let attempt = 0; ; attempt++) {
    const last = await db.floorPlanVersion.findFirst({
      where: { unitId: input.unitId },
      orderBy: { number: "desc" },
      select: { number: true },
    });
    try {
      return await db.floorPlanVersion.create({
        data: {
          organizationId: input.organizationId,
          unitId: input.unitId,
          number: (last?.number ?? 0) + 1,
          data: input.plan as unknown as Prisma.InputJsonValue,
          origin: input.origin,
          note: input.note ?? null,
          sourceAssetId: input.sourceAssetId ?? null,
          jobId: input.jobId ?? null,
          createdById: input.createdById ?? null,
        },
        select: versionSelect,
      });
    } catch (error) {
      const conflict = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
      if (!conflict || attempt >= 4) throw error;
    }
  }
}

/** Image the parser reads: the display variant (PDFs are rendered to it while processing). */
async function planImage(assetId: string) {
  const variant = await db.assetVariant.findFirst({ where: { assetId, kind: "display" } });
  if (!variant) return null;
  return { image: await getStorage().get(variant.storageKey), width: variant.width, height: variant.height };
}

/**
 * Runs a claimed floor plan job: reads the plan, scales it to the unit's area when the drawing
 * gave no scale, and saves the result as a new version. Throws on failure (caller refunds).
 */
export async function runFloorplanJob(job: {
  id: string;
  organizationId: string;
  assetId: string | null;
  createdById: string | null;
}) {
  const asset = job.assetId
    ? await db.asset.findUnique({ where: { id: job.assetId }, include: { unit: true } })
    : null;
  const source = asset ? await planImage(asset.id) : null;
  if (!asset || !source) return { error: "source_missing" as const };
  const parser = getAi().floorplan;
  const started = Date.now();
  let output;
  try {
    output = await parser.parse(source.image);
  } catch (error) {
    console.error(`floorplan ${job.id} failed`, error);
    return {
      error:
        error instanceof RetryableAiError
          ? ("provider_unavailable" as const)
          : ("generation_failed" as const),
    };
  }
  await logAiUsage("vision", output, {
    organizationId: job.organizationId,
    jobId: job.id,
    assetId: asset.id,
    durationMs: Date.now() - started,
  });
  let plan = output.plan;
  if (plan.walls.length === 0 && plan.rooms.length === 0)
    return { error: "plan_not_recognized" as const, output };
  const unitArea = asset.unit.areaM2 ? Number(asset.unit.areaM2) : null;
  if (unitArea && plan.calibration?.method !== "dimension" && plan.rooms.length) {
    plan = calibrateByTotalArea(plan, unitArea);
  }
  // Coordinates of the source image are relative to the variant the parser read.
  if (plan.source) {
    const scaleX = (source.width ?? plan.source.width) / plan.source.width;
    plan = {
      ...plan,
      source: {
        ...plan.source,
        assetId: asset.id,
        width: source.width ?? plan.source.width,
        height: source.height ?? plan.source.height,
        pixelsPerMetre: plan.source.pixelsPerMetre * scaleX,
        originX: plan.source.originX * scaleX,
        originY: plan.source.originY * scaleX,
      },
    };
  }
  const version = await addVersion({
    organizationId: job.organizationId,
    unitId: asset.unitId,
    plan: planSchema.parse(plan),
    origin: "recognized",
    sourceAssetId: asset.id,
    jobId: job.id,
    createdById: job.createdById,
  });
  return { version, output, plan };
}
