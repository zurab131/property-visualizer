import { withOrg } from "@/server/api-context";
import { tourRepo } from "@/server/tours/service";

/** Changes tour settings: publishing, language, price, contacts, disclaimer. */
export async function PATCH(request: Request, { params }: RouteContext<"/api/tours/[id]">) {
  const { id } = await params;
  return withOrg(async (ctx) => Response.json(await tourRepo(ctx).update(id, await request.json())));
}
