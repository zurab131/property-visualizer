import type { NextRequest } from "next/server";
import { notFound, withOrg } from "@/server/api-context";
import { assetRepo } from "@/server/assets/service";
import { getStorage } from "@/server/storage";

/**
 * Members open files through this route: it checks access, then redirects to a short-lived signed URL.
 * ?variant=thumb|display serves the metadata-free copies; ?variant=original only for PDFs (download).
 */
export async function GET(request: NextRequest, { params }: RouteContext<"/api/assets/[id]/file">) {
  const { id } = await params;
  const wanted = request.nextUrl.searchParams.get("variant") ?? "display";
  return withOrg(async (ctx) => {
    const asset = await assetRepo(ctx).get(id);
    if (!asset || asset.status !== "ready") return notFound();
    const storage = getStorage();
    let url: string;
    if (wanted === "original" && asset.mimeType === "application/pdf") {
      url = await storage.presignGet(asset.storageKey, 300, asset.originalName);
    } else {
      const variant = asset.variants.find((v) => v.kind === wanted);
      if (!variant) return notFound();
      url = await storage.presignGet(variant.storageKey, 300);
    }
    return new Response(null, {
      status: 302,
      headers: { Location: url, "Cache-Control": "private, max-age=240" },
    });
  });
}
