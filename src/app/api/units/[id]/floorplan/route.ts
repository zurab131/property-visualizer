import { withOrg } from "@/server/api-context";
import { floorplanRepo } from "@/server/floorplan/service";

/** The unit's current plan and its versions. */
export async function GET(_request: Request, { params }: RouteContext<"/api/units/[id]/floorplan">) {
  const { id } = await params;
  return withOrg(async (ctx) =>
    Response.json(await floorplanRepo(ctx).current(id), { headers: { "Cache-Control": "no-store" } }),
  );
}

/** Saves the edited plan as a new version. */
export async function POST(request: Request, { params }: RouteContext<"/api/units/[id]/floorplan">) {
  const { id } = await params;
  return withOrg(async (ctx) =>
    Response.json(await floorplanRepo(ctx).save(id, await request.json()), { status: 201 }),
  );
}
