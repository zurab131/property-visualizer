import { isProviderId } from "@/server/billing/providers";
import { handleWebhook, SignatureError } from "@/server/billing/service";

/** Payment provider webhooks: signature checked over the raw body, every event applied once. */
export async function POST(request: Request, { params }: RouteContext<"/api/webhooks/[provider]">) {
  const { provider } = await params;
  if (!isProviderId(provider)) return Response.json({ error: "not_found" }, { status: 404 });
  const raw = await request.text();
  try {
    const result = await handleWebhook(provider, raw, request.headers);
    return Response.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof SignatureError) return Response.json({ error: error.message }, { status: 401 });
    if (error instanceof SyntaxError) return Response.json({ error: "invalid_json" }, { status: 400 });
    console.error(`webhook ${provider} failed`, error);
    // 5xx: the provider retries later
    return Response.json({ error: "failed" }, { status: 500 });
  }
}
