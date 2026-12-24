import { notFound, withOrg } from "@/server/api-context";
import { getStorage } from "@/server/storage";
import { leadRepo } from "@/server/tours/service";

/** The 3D view the buyer saw when sending the request (members only). */
export async function GET(_request: Request, { params }: RouteContext<"/api/leads/[id]/snapshot">) {
  const { id } = await params;
  return withOrg(async (ctx) => {
    const lead = await leadRepo(ctx).get(id);
    if (!lead?.snapshotKey) return notFound();
    return new Response(null, {
      status: 302,
      headers: {
        Location: await getStorage().presignGet(lead.snapshotKey, 300),
        "Cache-Control": "private, max-age=240",
      },
    });
  });
}
