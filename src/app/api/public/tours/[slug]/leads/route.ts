import { clientIp, createLead } from "@/server/tours/public";
import { publicHandler } from "@/server/tours/http";

/** A buyer's request from the public tour. */
export async function POST(request: Request, { params }: RouteContext<"/api/public/tours/[slug]/leads">) {
  const { slug } = await params;
  const origin = process.env.BETTER_AUTH_URL ?? new URL(request.url).origin;
  return publicHandler(async () =>
    Response.json(await createLead(slug, await request.json(), clientIp(request), origin), { status: 201 }),
  );
}
