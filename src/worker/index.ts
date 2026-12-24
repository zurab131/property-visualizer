/**
 * Background worker: `pnpm worker` (Railway or any Node host, set JOB_RUNNER=queue on the web app).
 * Runs file processing and AI generation from the pg-boss queue, plus scheduled maintenance.
 */
import "dotenv/config";
import { PgBoss } from "pg-boss";
import { handlers } from "@/server/jobs/handlers";
import { jobNames, type JobName } from "@/server/jobs/names";

const concurrency: Partial<Record<JobName, number>> = {
  [jobNames.processAsset]: 4,
  [jobNames.analyzeAsset]: 4,
  [jobNames.runGeneration]: 2,
};

export async function startWorker() {
  const boss = new PgBoss({ connectionString: process.env.DATABASE_URL! });
  boss.on("error", (error) => console.error("pg-boss", error));
  await boss.start();

  for (const name of Object.values(jobNames)) {
    await boss.createQueue(name);
    await boss.work<Record<string, unknown>>(
      name,
      { localConcurrency: concurrency[name] ?? 1, batchSize: 1 },
      async ([job]) => {
        if (job) await handlers[name](job.data);
      },
    );
  }
  await boss.schedule(jobNames.cleanupUploads, "17 3 * * *");
  await boss.schedule(jobNames.resumePaused, "*/10 * * * *");
  // Bank subscriptions, reminder invoices, ended contracts (Paddle renews by itself).
  await boss.schedule(jobNames.renewSubscriptions, "23 6 * * *");
  console.log("worker: listening for", Object.values(jobNames).join(", "));
  return boss;
}

if (process.argv[1]?.endsWith("worker/index.ts")) {
  startWorker()
    .then((boss) => {
      for (const signal of ["SIGINT", "SIGTERM"] as const) {
        process.on(signal, async () => {
          console.log("worker: stopping");
          await boss.stop({ graceful: true, timeout: 30_000 });
          process.exit(0);
        });
      }
    })
    .catch((error) => {
      console.error("worker: failed to start", error);
      process.exit(1);
    });
}
