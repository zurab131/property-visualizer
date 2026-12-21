import { z } from "zod";
import { notFound, withOrg } from "@/server/api-context";
import { assetRepo } from "@/server/assets/service";

const patchInput = z.object({ roomId: z.string().min(1).nullable() });

export async function PATCH(request: Request, { params }: RouteContext<"/api/assets/[id]">) {
  const { id } = await params;
  return withOrg(async (ctx) => {
    const { roomId } = patchInput.parse(await request.json());
    const asset = await assetRepo(ctx).assignRoom(id, roomId);
    return asset ? Response.json(asset) : notFound();
  });
}

export async function DELETE(_request: Request, { params }: RouteContext<"/api/assets/[id]">) {
  const { id } = await params;
  return withOrg(async (ctx) =>
    (await assetRepo(ctx).remove(id)) ? new Response(null, { status: 204 }) : notFound(),
  );
}
