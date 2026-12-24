import { withOrg } from "@/server/api-context";
import { tourRepo } from "@/server/tours/service";

/** The unit's public tour (or null) and what the plan allows. */
export async function GET(_request: Request, { params }: RouteContext<"/api/units/[id]/tour">) {
  const { id } = await params;
  return withOrg(async (ctx) =>
    Response.json(await tourRepo(ctx).forUnit(id), { headers: { "Cache-Control": "no-store" } }),
  );
}

/** Creates the unit's tour (unpublished, with starter finish packages). */
export async function POST(_request: Request, { params }: RouteContext<"/api/units/[id]/tour">) {
  const { id } = await params;
  return withOrg(async (ctx) => Response.json(await tourRepo(ctx).create(id), { status: 201 }));
}
