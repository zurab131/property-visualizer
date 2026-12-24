import { withOrg } from "@/server/api-context";
import { tourRepo } from "@/server/tours/service";

/** Views, time, clicks and leads per finish package (?days=30). */
export async function GET(request: Request, { params }: RouteContext<"/api/tours/[id]/report">) {
  const { id } = await params;
  const days = Math.min(365, Math.max(1, Number(new URL(request.url).searchParams.get("days")) || 30));
  return withOrg(async (ctx) =>
    Response.json(await tourRepo(ctx).report(id, days), { headers: { "Cache-Control": "no-store" } }),
  );
}
