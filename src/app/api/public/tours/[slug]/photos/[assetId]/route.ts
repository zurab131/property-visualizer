import { db } from "@/server/db";
import { getStorage } from "@/server/storage";
import { imageRedirect } from "@/server/tours/http";

/** A photo of a published tour's unit: only the metadata-free copies (?variant=thumb|display). */
export async function GET(
  request: Request,
  { params }: RouteContext<"/api/public/tours/[slug]/photos/[assetId]">,
) {
  const { slug, assetId } = await params;
  const kind = new URL(request.url).searchParams.get("variant") === "thumb" ? "thumb" : "display";
  const variant = await db.assetVariant.findFirst({
    where: {
      kind,
      asset: { id: assetId, kind: "photo", status: "ready", unit: { tour: { slug, published: true } } },
    },
    select: { storageKey: true },
  });
  if (!variant) return Response.json({ error: "not_found" }, { status: 404 });
  return imageRedirect(await getStorage().presignGet(variant.storageKey, 300));
}
