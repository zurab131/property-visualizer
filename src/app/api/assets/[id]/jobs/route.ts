import { withOrg } from "@/server/api-context";
import { assetRepo } from "@/server/assets/service";
import { credits } from "@/server/credits";
import { generationRepo, resultImages } from "@/server/generation";

/** Jobs of one photo with their result image count, its analysis and the balance (polled by the workspace). */
export async function GET(_request: Request, { params }: RouteContext<"/api/assets/[id]/jobs">) {
  const { id } = await params;
  return withOrg(async (ctx) => {
    const [jobs, asset] = await Promise.all([generationRepo(ctx).listForAsset(id), assetRepo(ctx).get(id)]);
    return Response.json(
      {
        jobs: jobs.map(({ result, ...job }) => ({ ...job, images: resultImages({ result }).length })),
        balance: await credits.balance(ctx.organizationId),
        analysis: asset?.analysis ?? null,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}
