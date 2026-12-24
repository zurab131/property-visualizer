import "server-only";
import { ZodError } from "zod";
import { PublicTourError } from "./public";

const statusOf = {
  not_found: 404,
  invalid_input: 400,
  invalid_phone: 400,
  too_many: 429,
  spam: 400,
} as const;

/** Maps public-tour errors to HTTP answers (no session involved). */
export async function publicHandler(handler: () => Promise<Response>) {
  try {
    return await handler();
  } catch (error) {
    if (error instanceof PublicTourError)
      return Response.json({ error: error.code }, { status: statusOf[error.code] });
    if (error instanceof ZodError) return Response.json({ error: "invalid_input" }, { status: 400 });
    if (error instanceof SyntaxError) return Response.json({ error: "invalid_json" }, { status: 400 });
    throw error;
  }
}

/** Short-lived redirect to a public image; browsers may reuse it for a few minutes. */
export function imageRedirect(url: string) {
  return new Response(null, {
    status: 302,
    headers: { Location: url, "Cache-Control": "public, max-age=240" },
  });
}
