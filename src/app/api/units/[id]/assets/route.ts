import { withOrg } from "@/server/api-context";
import { assetRepo } from "@/server/assets/service";

export async function GET(_request: Request, { params }: RouteContext<"/api/units/[id]/assets">) {
  const { id } = await params;
  return withOrg(async (ctx) =>
    Response.json(await assetRepo(ctx).list(id), { headers: { "Cache-Control": "no-store" } }),
  );
}
