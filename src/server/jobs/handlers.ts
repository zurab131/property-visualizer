import "server-only";
import { analyzeAsset } from "@/server/assets/analyze";
import { processAsset } from "@/server/assets/process";
import { cleanupAbandonedUploads } from "@/server/assets/cleanup";
import { runRenewals } from "@/server/billing/service";
import { resumePausedJobs, runGenerationJob } from "@/server/generation";
import { jobNames, type JobName } from "./names";
import { enqueue } from "./queue";

/** What each background job does. The same code runs inline (web) or in the worker. */
export const handlers: Record<JobName, (data: Record<string, unknown>) => Promise<unknown>> = {
  [jobNames.processAsset]: async (data) => {
    const assetId = String(data.assetId);
    const result = await processAsset(assetId);
    if (result.status === "ready") await enqueue(jobNames.analyzeAsset, { assetId });
    return result;
  },
  [jobNames.analyzeAsset]: (data) => analyzeAsset(String(data.assetId)),
  [jobNames.runGeneration]: (data) => runGenerationJob(String(data.jobId)),
  [jobNames.cleanupUploads]: () => cleanupAbandonedUploads(),
  [jobNames.resumePaused]: () => resumePausedJobs(),
  [jobNames.renewSubscriptions]: () => runRenewals(),
};
