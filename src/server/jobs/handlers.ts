import "server-only";
import { processAsset } from "@/server/assets/process";
import { cleanupAbandonedUploads } from "@/server/assets/cleanup";
import { resumePausedJobs, runGenerationJob } from "@/server/generation";
import { jobNames, type JobName } from "./names";

/** What each background job does. The same code runs inline (web) or in the worker. */
export const handlers: Record<JobName, (data: Record<string, unknown>) => Promise<unknown>> = {
  [jobNames.processAsset]: (data) => processAsset(String(data.assetId)),
  [jobNames.runGeneration]: (data) => runGenerationJob(String(data.jobId)),
  [jobNames.cleanupUploads]: () => cleanupAbandonedUploads(),
  [jobNames.resumePaused]: () => resumePausedJobs(),
};
