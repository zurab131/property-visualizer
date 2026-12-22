import { withOrg } from "@/server/api-context";
import { credits } from "@/server/credits";
import { generationRepo, resultImages } from "@/server/generation";

/** Jobs of one photo with their result image count, plus the current balance (polled by the workspace). */
export async function GET(_request: Request, { params }: RouteContext<"/api/assets/[id]/jobs">) {
  const { id } = await params;
  return withOrg(async (ctx) => {
    const jobs = await generationRepo(ctx).listForAsset(id);
    return Response.json(
      {
        jobs: jobs.map(({ result, ...job }) => ({ ...job, images: resultImages({ result }).length })),
        balance: await credits.balance(ctx.organizationId),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}
