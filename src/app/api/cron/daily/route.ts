import { timingSafeEqual } from "node:crypto";
import { runRenewals } from "@/server/billing/service";

/**
 * Daily maintenance for deployments without the worker (Vercel Cron calls it with
 * "Authorization: Bearer $CRON_SECRET"). With the worker, the same job runs on its schedule.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const got = Buffer.from(request.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret ?? ""}`);
  if (!secret || got.length !== want.length || !timingSafeEqual(got, want))
    return Response.json({ error: "unauthorized" }, { status: 401 });
  return Response.json({ renewals: await runRenewals() });
}
