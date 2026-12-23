import { notFound, withOrg } from "@/server/api-context";
import { generationRepo, resultImages } from "@/server/generation";
import { getStorage } from "@/server/storage";

/** A result image of a finished job, for members only (redirect to a short-lived signed URL; ?download to save). */
export async function GET(request: Request, { params }: RouteContext<"/api/jobs/[id]/images/[n]">) {
  const { id, n } = await params;
  const download = new URL(request.url).searchParams.has("download");
  return withOrg(async (ctx) => {
    const job = await generationRepo(ctx).get(id);
    const image = job && job.status === "done" ? resultImages(job)[Number(n) - 1] : undefined;
    if (!image) return notFound();
    return new Response(null, {
      status: 302,
      headers: {
        Location: await getStorage().presignGet(image.key, 300, download ? `renovation-${n}.jpg` : undefined),
        "Cache-Control": download ? "no-store" : "private, max-age=240",
      },
    });
  });
}
