import { publicHandler } from "@/server/tours/http";
import { recordEvents } from "@/server/tours/public";

/** Anonymous analytics from the public tour (sent with navigator.sendBeacon, so text/plain is accepted). */
export async function POST(request: Request, { params }: RouteContext<"/api/public/tours/[slug]/events">) {
  const { slug } = await params;
  return publicHandler(async () => Response.json(await recordEvents(slug, JSON.parse(await request.text()))));
}
