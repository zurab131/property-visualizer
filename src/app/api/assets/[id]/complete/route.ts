import { after } from "next/server";
import { withOrg } from "@/server/api-context";
import { processAsset } from "@/server/assets/process";
import { assetRepo } from "@/server/assets/service";

export const maxDuration = 120;

/** Confirms an upload; processing continues after the response (sprint 3: background worker). */
export async function POST(_request: Request, { params }: RouteContext<"/api/assets/[id]/complete">) {
  const { id } = await params;
  return withOrg(async (ctx) => {
    const result = await assetRepo(ctx).completeUpload(id);
    if (result.status === "processing") after(() => processAsset(id));
    return Response.json(result);
  });
}
