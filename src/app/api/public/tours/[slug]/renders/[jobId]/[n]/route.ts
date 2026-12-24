import { db } from "@/server/db";
import { getStorage } from "@/server/storage";
import { imageRedirect } from "@/server/tours/http";
import { renderBelongsToUnit } from "@/server/tours/renders";

/** A renovation result of a photo of a published tour's unit. */
export async function GET(
  _request: Request,
  { params }: RouteContext<"/api/public/tours/[slug]/renders/[jobId]/[n]">,
) {
  const { slug, jobId, n } = await params;
  const tour = await db.tour.findFirst({ where: { slug, published: true }, select: { unitId: true } });
  const image = tour ? await renderBelongsToUnit(tour.unitId, jobId, Number(n)) : undefined;
  if (!image) return Response.json({ error: "not_found" }, { status: 404 });
  return imageRedirect(await getStorage().presignGet(image.key, 300));
}
