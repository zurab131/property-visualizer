import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import type { AiCallMeta } from "@/server/ai";

/** Writes one line of the AI cost log. Free (mock) calls are logged too, at $0. */
export function logAiUsage(
  kind: "vision" | "image_edit" | "benchmark",
  meta: AiCallMeta,
  extra: { organizationId?: string; jobId?: string; assetId?: string; durationMs?: number } = {},
) {
  return db.aiUsage.create({
    data: {
      kind,
      provider: meta.provider,
      model: meta.model,
      costUsd: new Prisma.Decimal(meta.costUsd.toFixed(4)),
      ...extra,
    },
  });
}
