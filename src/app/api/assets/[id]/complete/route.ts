import { enqueue } from "@/server/jobs/queue";
import { jobNames } from "@/server/jobs/names";
import { withOrg } from "@/server/api-context";
import { assetRepo } from "@/server/assets/service";

export const maxDuration = 120;

/** Confirms an upload and queues processing (inline after the response, or the worker). */
export async function POST(_request: Request, { params }: RouteContext<"/api/assets/[id]/complete">) {
  const { id } = await params;
  return withOrg(async (ctx) => {
    const result = await assetRepo(ctx).completeUpload(id);
    if (result.status === "processing") await enqueue(jobNames.processAsset, { assetId: id });
    return Response.json(result);
  });
}
