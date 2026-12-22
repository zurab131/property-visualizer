import "server-only";
import { after } from "next/server";
import { PgBoss } from "pg-boss";
import type { JobName } from "./names";

/**
 * JOB_RUNNER=inline (default): jobs run in the web process right after the response — fine for
 * development and a staging without a worker. JOB_RUNNER=queue: jobs go to pg-boss and the worker
 * (`pnpm worker`) runs them, with retries and schedules.
 */
export function jobRunner() {
  return process.env.JOB_RUNNER === "queue" ? "queue" : "inline";
}

const globalForBoss = globalThis as unknown as { pgBoss?: Promise<PgBoss> };

/** A sending-only pg-boss client for the web process (no maintenance, no schedules). */
function sender() {
  globalForBoss.pgBoss ??= (async () => {
    const boss = new PgBoss({
      connectionString: process.env.DATABASE_URL!,
      supervise: false,
      schedule: false,
    });
    boss.on("error", (error) => console.error("pg-boss", error));
    await boss.start();
    return boss;
  })();
  return globalForBoss.pgBoss;
}

async function runInline(name: JobName, data: Record<string, unknown>) {
  const { handlers } = await import("./handlers");
  try {
    await handlers[name](data);
  } catch (error) {
    console.error(`inline job ${name} failed`, error);
  }
}

export async function enqueue(name: JobName, data: Record<string, unknown>) {
  if (jobRunner() === "queue") {
    await (await sender()).send(name, data, { retryLimit: 2, retryDelay: 10, retryBackoff: true });
    return;
  }
  const task = () => runInline(name, data);
  try {
    after(task);
  } catch {
    // Outside a request (scripts, tests): run without waiting.
    void task();
  }
}
