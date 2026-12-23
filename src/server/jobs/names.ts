/** Background job names. Data is always a small JSON object with ids, never file contents. */
export const jobNames = {
  processAsset: "asset-process",
  analyzeAsset: "asset-analyze",
  runGeneration: "generation-run",
  cleanupUploads: "maintenance-cleanup-uploads",
  resumePaused: "maintenance-resume-paused",
} as const;

export type JobName = (typeof jobNames)[keyof typeof jobNames];
