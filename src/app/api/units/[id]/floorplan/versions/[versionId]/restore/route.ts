import { withOrg } from "@/server/api-context";
import { floorplanRepo } from "@/server/floorplan/service";

/** Makes an older version current again (as a new version, nothing is lost). */
export async function POST(
  _request: Request,
  { params }: RouteContext<"/api/units/[id]/floorplan/versions/[versionId]/restore">,
) {
  const { id, versionId } = await params;
  return withOrg(async (ctx) =>
    Response.json(await floorplanRepo(ctx).restore(id, versionId), { status: 201 }),
  );
}
