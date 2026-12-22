import "server-only";
import { db } from "@/server/db";
import { sendMail } from "@/server/mail";

/** AI_DAILY_LIMIT_USD (default 5): what paid AI may cost per UTC day across the platform. */
export function dailyLimitUsd() {
  const value = Number(process.env.AI_DAILY_LIMIT_USD ?? 5);
  return Number.isFinite(value) && value >= 0 ? value : 5;
}

function startOfUtcDay(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/** Spent today (actual cost of finished paid jobs) plus reserved (estimates of queued/running ones). */
export async function spendToday() {
  const since = startOfUtcDay();
  const [finished, reserved] = await Promise.all([
    db.generationJob.aggregate({
      where: { paid: true, finishedAt: { gte: since } },
      _sum: { providerCostUsd: true },
    }),
    db.generationJob.aggregate({
      where: { paid: true, status: { in: ["queued", "processing"] } },
      _sum: { estimatedCostUsd: true },
    }),
  ]);
  return Number(finished._sum.providerCostUsd ?? 0) + Number(reserved._sum.estimatedCostUsd ?? 0);
}

export async function fitsDailyLimit(estimateUsd: number) {
  return (await spendToday()) + estimateUsd <= dailyLimitUsd();
}

/** Tells the platform admin once per day that paid jobs are paused. */
export async function alertLimitReached() {
  const today = startOfUtcDay().toISOString().slice(0, 10);
  const key = "ai_limit_alert";
  const previous = await db.systemState.findUnique({ where: { key } });
  if (previous?.value === today) return false;
  await db.systemState.upsert({ where: { key }, create: { key, value: today }, update: { value: today } });
  const to = process.env.ADMIN_EMAIL;
  if (!to) {
    console.warn("AI daily spend limit reached; set ADMIN_EMAIL to be notified");
    return true;
  }
  const limit = dailyLimitUsd().toFixed(2);
  const text = `The daily AI spend limit ($${limit}) is reached. New paid generation jobs are paused and resume automatically when the limit allows (next UTC day or after raising AI_DAILY_LIMIT_USD).`;
  await sendMail({ to, subject: "AI spend limit reached — paid jobs paused", text, html: `<p>${text}</p>` });
  return true;
}
