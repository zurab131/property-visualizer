import "server-only";
import sharp from "sharp";
import { z } from "zod";
import { MAX_VARIANTS, renovationPrice, targetStages } from "@/config/generation";
import { Prisma } from "@/generated/prisma/client";
import { getAi, RetryableAiError } from "@/server/ai";
import { recordAudit } from "@/server/audit";
import { credits } from "@/server/credits";
import { db } from "@/server/db";
import { enqueue } from "@/server/jobs/queue";
import { jobNames } from "@/server/jobs/names";
import { assertCan, type OrgContext } from "@/server/org-context";
import { priceRows } from "@/server/pricing";
import { alertLimitReached, fitsDailyLimit } from "@/server/spend-limit";
import { getStorage } from "@/server/storage";
import { logAiUsage } from "@/server/ai-usage";
import { geometryMinScore, geometryScore } from "@/server/ai/image-metrics";
import { renovationPrompt } from "@/server/ai/prompts";
import { styleByKey } from "@/server/styles";
import { runFloorplanJob } from "@/server/floorplan/service";
import { GenerationError } from "@/server/generation-error";

export const renovationInput = z.object({
  assetId: z.string().min(1),
  variants: z.number().int().min(1).max(MAX_VARIANTS),
  hd: z.boolean().default(false),
  furniture: z.boolean().default(false),
  stage: z.enum(targetStages),
  style: z.string().max(60).optional(),
  prompt: z.string().trim().max(500).optional(),
});
export type RenovationParams = z.infer<typeof renovationInput>;

export { GenerationError };

const MAX_ATTEMPTS = 3;

const jobSelect = {
  id: true,
  assetId: true,
  operation: true,
  params: true,
  status: true,
  error: true,
  creditsCharged: true,
  result: true,
  createdAt: true,
  finishedAt: true,
} as const;

export function generationRepo(ctx: OrgContext) {
  const scope = { organizationId: ctx.organizationId };
  return {
    /** Prices, charges and queues a renovation. The price is fixed in the job at this moment. */
    async startRenovation(input: unknown) {
      assertCan(ctx, "project", "update");
      const params = renovationInput.parse(input);
      const asset = await db.asset.findFirst({ where: { ...scope, id: params.assetId } });
      if (!asset) throw new GenerationError("not_found");
      if (asset.status !== "ready" || asset.kind !== "photo") throw new GenerationError("not_ready");

      // Style and furniture only apply to a finished renovation.
      if (params.stage !== "finished") Object.assign(params, { style: undefined, furniture: false });
      else if (!params.style || !(await styleByKey(params.style))) throw new GenerationError("unknown_style");

      const rows = await priceRows("renovation");
      const price = renovationPrice(rows, params);
      const provider = getAi().imageEdit;
      const estimate = provider.estimateCostUsd(params);
      const paused = provider.paid && !(await fitsDailyLimit(estimate));

      const job = await db.$transaction(async (tx) => {
        const created = await tx.generationJob.create({
          data: {
            ...scope,
            assetId: asset.id,
            operation: "renovation",
            params,
            status: paused ? "paused" : "queued",
            creditsCharged: price.credits,
            pricingVersion: price.version,
            provider: provider.name,
            paid: provider.paid,
            estimatedCostUsd: new Prisma.Decimal(estimate),
            createdById: ctx.userId,
          },
          select: jobSelect,
        });
        // Throws InsufficientCredits and rolls the job back when the balance is too low.
        await credits.charge(
          { ...scope, amount: price.credits, jobId: created.id, createdById: ctx.userId },
          tx,
        );
        return created;
      });

      await recordAudit({ ...scope, userId: ctx.userId, action: "generation.start", target: job.id });
      if (paused) await alertLimitReached();
      else await enqueue(jobNames.runGeneration, { jobId: job.id });
      return job;
    },

    listForAsset(assetId: string) {
      assertCan(ctx, "project", "read");
      return db.generationJob.findMany({
        where: { ...scope, assetId },
        orderBy: { createdAt: "desc" },
        take: 20,
        select: jobSelect,
      });
    },

    get(jobId: string) {
      assertCan(ctx, "project", "read");
      return db.generationJob.findFirst({ where: { ...scope, id: jobId } });
    },
  };
}

export type JobListItem = Awaited<ReturnType<ReturnType<typeof generationRepo>["listForAsset"]>>[number];

type ResultImage = { key: string; width: number; height: number; geometry: number | null };

/** Marks the job failed and refunds it in one transaction, so nobody sees one without the other. */
async function failAndRefund(jobId: string, error: string) {
  await db.$transaction(async (tx) => {
    const job = await tx.generationJob.update({
      where: { id: jobId },
      data: { status: "failed", error, finishedAt: new Date() },
    });
    const refunded = await tx.creditLedgerEntry.findUnique({
      where: { idempotencyKey: `job:${job.id}:refund` },
      select: { id: true },
    });
    if (refunded || job.creditsCharged === 0) return;
    await credits.refund(
      { organizationId: job.organizationId, amount: job.creditsCharged, jobId: job.id, note: error },
      tx,
    );
  });
}

/** One free automatic retry when the result changed the room's structure. */
const GEOMETRY_ATTEMPTS = 2;

/**
 * Runs one generation job. Safe to call twice: only a "queued" job is claimed.
 * Retries temporary provider failures; regenerates once when walls/windows moved;
 * any final failure refunds the credits. Every provider call is written to the cost log.
 */
export async function runGenerationJob(jobId: string) {
  const claimed = await db.generationJob.updateMany({
    where: { id: jobId, status: "queued" },
    data: { status: "processing", startedAt: new Date() },
  });
  if (claimed.count === 0) return { status: "skipped" as const };

  const job = await db.generationJob.findUniqueOrThrow({
    where: { id: jobId },
    include: { asset: { include: { variants: true } } },
  });
  const started = Date.now();

  if (job.operation === "floorplan") {
    const outcome = await runFloorplanJob(job);
    const cost = outcome.output?.costUsd ?? 0;
    if ("error" in outcome && outcome.error) {
      await db.generationJob.update({
        where: { id: job.id },
        data: { attempts: 1, providerCostUsd: new Prisma.Decimal(cost.toFixed(4)) },
      });
      await failAndRefund(job.id, outcome.error);
      return { status: "failed" as const };
    }
    await db.generationJob.update({
      where: { id: job.id },
      data: {
        status: "done",
        attempts: 1,
        error: null,
        result: {
          versionId: outcome.version!.id,
          rooms: outcome.plan!.rooms.length,
          walls: outcome.plan!.walls.length,
        },
        provider: outcome.output!.provider,
        model: outcome.output!.model,
        providerCostUsd: new Prisma.Decimal(cost.toFixed(4)),
        durationMs: Date.now() - started,
        finishedAt: new Date(),
      },
    });
    return { status: "done" as const };
  }
  const source = job.asset?.variants.find((v) => v.kind === "display");
  if (!source) {
    await failAndRefund(job.id, "source_missing");
    return { status: "failed" as const };
  }

  const params = renovationInput.parse(job.params);
  const style = params.style ? await styleByKey(params.style) : null;
  const analysis = job.asset?.analysis as { roomType?: string } | null;
  const prompt = renovationPrompt({
    stage: params.stage,
    stylePrompt: style?.prompt,
    furniture: params.furniture,
    roomType: analysis?.roomType,
    wishes: params.prompt,
  });
  const storage = getStorage();
  const provider = getAi().imageEdit;
  const image = await storage.get(source.storageKey);
  const minScore = geometryMinScore();
  let totalCost = 0;
  let attempts = 0;

  for (let geometryAttempt = 1; geometryAttempt <= GEOMETRY_ATTEMPTS; geometryAttempt++) {
    let output: Awaited<ReturnType<typeof provider.renovate>> | null = null;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS && !output; attempt++) {
      attempts++;
      await db.generationJob.update({ where: { id: job.id }, data: { attempts } });
      const callStarted = Date.now();
      try {
        output = await provider.renovate({
          image,
          prompt,
          variants: params.variants,
          hd: params.hd,
          aspectRatio: (source.width ?? 4) / (source.height ?? 3),
        });
        totalCost += output.costUsd;
        await logAiUsage("image_edit", output, {
          organizationId: job.organizationId,
          jobId: job.id,
          assetId: job.assetId ?? undefined,
          durationMs: Date.now() - callStarted,
        });
      } catch (error) {
        const retry = error instanceof RetryableAiError && attempt < MAX_ATTEMPTS;
        console.error(`generation ${job.id} attempt ${attempt} failed`, error);
        if (!retry) {
          await failAndRefund(
            job.id,
            error instanceof RetryableAiError ? "provider_unavailable" : "generation_failed",
          );
          return { status: "failed" as const };
        }
        await new Promise((r) => setTimeout(r, 500 * 2 ** (attempt - 1)));
      }
    }
    if (!output) break;

    const scores = await Promise.all(output.images.map((result) => geometryScore(image, result)));
    const broken = scores.some((score) => score !== null && score < minScore);
    if (broken && geometryAttempt < GEOMETRY_ATTEMPTS) {
      console.warn(`generation ${job.id}: geometry changed (${scores.join(", ")}), regenerating`);
      continue;
    }
    if (broken) {
      await db.generationJob.update({
        where: { id: job.id },
        data: { providerCostUsd: new Prisma.Decimal(totalCost.toFixed(4)) },
      });
      await failAndRefund(job.id, "geometry_mismatch");
      return { status: "failed" as const };
    }

    const images: ResultImage[] = [];
    for (const [i, buffer] of output.images.entries()) {
      const key = `org/${job.organizationId}/jobs/${job.id}/${i + 1}.jpg`;
      await storage.put(key, buffer, "image/jpeg");
      const { width = 0, height = 0 } = await sharp(buffer).metadata();
      images.push({ key, width, height, geometry: scores[i] ?? null });
    }
    await db.generationJob.update({
      where: { id: job.id },
      data: {
        status: "done",
        error: null,
        result: { images, prompt },
        provider: output.provider,
        model: output.model,
        providerCostUsd: new Prisma.Decimal(totalCost.toFixed(4)),
        durationMs: Date.now() - started,
        finishedAt: new Date(),
      },
    });
    return { status: "done" as const };
  }
  await failAndRefund(job.id, "generation_failed");
  return { status: "failed" as const };
}

/** Moves paused paid jobs back to the queue, oldest first, while the daily limit allows. */
export async function resumePausedJobs() {
  const paused = await db.generationJob.findMany({
    where: { status: "paused" },
    orderBy: { createdAt: "asc" },
    take: 100,
  });
  let resumed = 0;
  for (const job of paused) {
    if (!(await fitsDailyLimit(Number(job.estimatedCostUsd)))) break;
    const { count } = await db.generationJob.updateMany({
      where: { id: job.id, status: "paused" },
      data: { status: "queued" },
    });
    if (count) {
      resumed++;
      await enqueue(jobNames.runGeneration, { jobId: job.id });
    }
  }
  return resumed;
}

/** Result images of a finished job (storage keys stay on the server). */
export function resultImages(job: { result: unknown }) {
  const images = (job.result as { images?: ResultImage[] } | null)?.images;
  return Array.isArray(images) ? images : [];
}
