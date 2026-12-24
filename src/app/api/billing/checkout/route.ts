import { withOrg } from "@/server/api-context";
import { billingRepo } from "@/server/billing/service";

export async function POST(request: Request) {
  return withOrg(async (ctx) => {
    const body = (await request.json()) as { locale?: string } & Record<string, unknown>;
    const origin = process.env.BETTER_AUTH_URL ?? new URL(request.url).origin;
    const locale =
      typeof body.locale === "string" && /^[a-z]{2}(-[A-Z]{2})?$/.test(body.locale) ? body.locale : "en";
    return Response.json(await billingRepo(ctx).checkout(body, { origin, locale }));
  });
}
