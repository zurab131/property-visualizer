import { z } from "zod";
import { notFound, withOrg } from "@/server/api-context";
import { mockEnabled } from "@/server/billing/providers/mock";
import { billingRepo, deliverMockWebhook } from "@/server/billing/service";

/** The test "bank page" reports the result: delivered as a signed webhook, like a real provider. */
export async function POST(request: Request) {
  if (!mockEnabled()) return notFound();
  return withOrg(async (ctx) => {
    const { paymentId, status } = z
      .object({ paymentId: z.string().max(40), status: z.enum(["paid", "failed"]) })
      .parse(await request.json());
    const payment = await billingRepo(ctx).payment(paymentId);
    if (!payment || payment.provider !== "mock") return notFound();
    return Response.json(await deliverMockWebhook(payment, status));
  });
}
