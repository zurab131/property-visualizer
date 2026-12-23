import "server-only";
import { getAi } from "@/server/ai";
import { logAiUsage } from "@/server/ai-usage";
import { db } from "@/server/db";
import { getStorage } from "@/server/storage";

/**
 * Looks at a ready photo once: room type, stage, quality problems. Free with the mock provider;
 * a paid vision provider costs ≈ fractions of a cent and is logged. Failures only skip the hints.
 */
export async function analyzeAsset(assetId: string) {
  const asset = await db.asset.findUnique({ where: { id: assetId }, include: { variants: true } });
  const display = asset?.variants.find((v) => v.kind === "display");
  if (!asset || asset.kind !== "photo" || asset.status !== "ready" || !display || asset.analyzedAt)
    return null;
  const started = Date.now();
  try {
    const image = await getStorage().get(display.storageKey);
    const result = await getAi().vision.analyzeRoom(image);
    await logAiUsage("vision", result, {
      organizationId: asset.organizationId,
      assetId,
      durationMs: Date.now() - started,
    });
    await db.asset.update({
      where: { id: assetId },
      data: { analysis: { ...result.analysis }, analyzedAt: new Date() },
    });
    return result.analysis;
  } catch (error) {
    console.error(`analysis of ${assetId} failed`, error);
    return null;
  }
}
