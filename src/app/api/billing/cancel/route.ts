import { withOrg } from "@/server/api-context";
import { billingRepo } from "@/server/billing/service";

export async function POST() {
  return withOrg(async (ctx) => {
    await billingRepo(ctx).cancel();
    return Response.json({ ok: true });
  });
}
