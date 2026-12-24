import { withOrg } from "@/server/api-context";
import { leadRepo } from "@/server/tours/service";

/** Marks a lead as new / contacted / closed. */
export async function PATCH(request: Request, { params }: RouteContext<"/api/leads/[id]">) {
  const { id } = await params;
  return withOrg(async (ctx) => Response.json(await leadRepo(ctx).setStatus(id, await request.json())));
}
