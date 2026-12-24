import { withOrg } from "@/server/api-context";
import { tourRepo } from "@/server/tours/service";

export async function PATCH(
  request: Request,
  { params }: RouteContext<"/api/tours/[id]/packages/[packageId]">,
) {
  const { id, packageId } = await params;
  return withOrg(async (ctx) =>
    Response.json(await tourRepo(ctx).updatePackage(id, packageId, await request.json())),
  );
}

export async function DELETE(
  _request: Request,
  { params }: RouteContext<"/api/tours/[id]/packages/[packageId]">,
) {
  const { id, packageId } = await params;
  return withOrg(async (ctx) => Response.json(await tourRepo(ctx).removePackage(id, packageId)));
}
