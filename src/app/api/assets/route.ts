import { withOrg } from "@/server/api-context";
import { assetRepo } from "@/server/assets/service";

/** Registers an upload and returns a direct, short-lived upload URL. */
export async function POST(request: Request) {
  return withOrg(async (ctx) => {
    const result = await assetRepo(ctx).createUpload(await request.json());
    return Response.json(result, { status: 201 });
  });
}
