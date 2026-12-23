import { withOrg } from "@/server/api-context";
import { credits } from "@/server/credits";
import { floorplanRepo } from "@/server/floorplan/service";

/** Starts plan recognition for a floor plan file: charges credits and queues it. */
export async function POST(request: Request) {
  return withOrg(async (ctx) => {
    const job = await floorplanRepo(ctx).startRecognition(await request.json());
    return Response.json({ job, balance: await credits.balance(ctx.organizationId) }, { status: 201 });
  });
}
