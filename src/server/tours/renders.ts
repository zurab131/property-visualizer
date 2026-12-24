import "server-only";
import { db } from "@/server/db";
import { resultImages } from "@/server/generation";

export interface PackageLook {
  id: string;
  stage: string;
  style: string | null;
  furniture: boolean;
}

/** A renovation result shown for a photo: image `n` of job `jobId`. */
export interface Render {
  assetId: string;
  jobId: string;
  n: number;
}

type Job = { id: string; assetId: string | null; params: unknown; result: unknown };

function matches(job: Job, pkg: PackageLook, strictFurniture: boolean) {
  const p = job.params as { stage?: string; style?: string; furniture?: boolean };
  if (p.stage !== pkg.stage) return false;
  if (pkg.stage !== "finished") return true;
  if (p.style !== pkg.style) return false;
  return !strictFurniture || Boolean(p.furniture) === pkg.furniture;
}

/**
 * For every package, the newest finished renovation of each photo that matches the package's
 * stage and style (and furniture, when such a result exists). Photos without a match are left out.
 */
export async function rendersByPackage(unitId: string, packages: PackageLook[]) {
  const jobs: Job[] = await db.generationJob.findMany({
    where: { operation: "renovation", status: "done", asset: { unitId, status: "ready" } },
    orderBy: { createdAt: "desc" },
    select: { id: true, assetId: true, params: true, result: true },
  });
  const out: Record<string, Render[]> = {};
  for (const pkg of packages) {
    const byAsset = new Map<string, Render>();
    for (const strict of [true, false]) {
      for (const job of jobs) {
        if (!job.assetId || byAsset.has(job.assetId) || !matches(job, pkg, strict)) continue;
        if (resultImages(job).length === 0) continue;
        byAsset.set(job.assetId, { assetId: job.assetId, jobId: job.id, n: 1 });
      }
    }
    out[pkg.id] = [...byAsset.values()];
  }
  return out;
}

/** Whether image `n` of job `jobId` is a renovation of a photo of this unit (public routes check this). */
export async function renderBelongsToUnit(unitId: string, jobId: string, n: number) {
  const job = await db.generationJob.findFirst({
    where: { id: jobId, operation: "renovation", status: "done", asset: { unitId } },
    select: { result: true },
  });
  return job ? resultImages(job)[n - 1] : undefined;
}
