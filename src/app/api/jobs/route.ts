import { withOrg } from "@/server/api-context";
import { credits } from "@/server/credits";
import { generationRepo } from "@/server/generation";

/** Starts a renovation: prices it, charges credits and queues it. 402 when credits are short. */
export async function POST(request: Request) {
  return withOrg(async (ctx) => {
    const job = await generationRepo(ctx).startRenovation(await request.json());
    return Response.json({ job, balance: await credits.balance(ctx.organizationId) }, { status: 201 });
  });
}
