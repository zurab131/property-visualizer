import { withOrg } from "@/server/api-context";
import { tourRepo } from "@/server/tours/service";

/** Adds a finish package. */
export async function POST(request: Request, { params }: RouteContext<"/api/tours/[id]/packages">) {
  const { id } = await params;
  return withOrg(async (ctx) =>
    Response.json(await tourRepo(ctx).addPackage(id, await request.json()), { status: 201 }),
  );
}

/** Reorders packages: body is the list of package ids, first to last. */
export async function PUT(request: Request, { params }: RouteContext<"/api/tours/[id]/packages">) {
  const { id } = await params;
  return withOrg(async (ctx) => Response.json(await tourRepo(ctx).reorder(id, await request.json())));
}
