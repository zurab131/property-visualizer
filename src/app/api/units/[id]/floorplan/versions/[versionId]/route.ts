import { withOrg } from "@/server/api-context";
import { floorplanRepo } from "@/server/floorplan/service";

export async function GET(
  _request: Request,
  { params }: RouteContext<"/api/units/[id]/floorplan/versions/[versionId]">,
) {
  const { id, versionId } = await params;
  return withOrg(async (ctx) =>
    Response.json(await floorplanRepo(ctx).version(id, versionId), {
      headers: { "Cache-Control": "no-store" },
    }),
  );
}
