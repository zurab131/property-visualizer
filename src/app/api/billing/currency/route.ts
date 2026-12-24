import { z } from "zod";
import { withOrg } from "@/server/api-context";
import { billingRepo } from "@/server/billing/service";

export async function POST(request: Request) {
  return withOrg(async (ctx) => {
    const { currency } = z.object({ currency: z.string().regex(/^[A-Z]{3}$/) }).parse(await request.json());
    await billingRepo(ctx).setCurrency(currency);
    return Response.json({ ok: true });
  });
}
