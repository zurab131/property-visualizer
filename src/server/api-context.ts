import "server-only";
import { ZodError } from "zod";
import { UploadError } from "@/server/assets/service";
import { BillingError } from "@/server/billing/service";
import { InsufficientCredits } from "@/server/credits";
import { GenerationError } from "@/server/generation";
import { AccessError, requireOrgContext, type OrgContext } from "@/server/org-context";
import { TourError } from "@/server/tours/service";

const status = { UNAUTHENTICATED: 401, NO_ORGANIZATION: 403, FORBIDDEN: 403 } as const;

/** Runs a JSON API handler with the caller's organization context and maps errors to HTTP codes. */
export async function withOrg(handler: (ctx: OrgContext) => Promise<Response>): Promise<Response> {
  try {
    return await handler(await requireOrgContext());
  } catch (error) {
    if (error instanceof AccessError)
      return Response.json({ error: error.code }, { status: status[error.code] });
    if (error instanceof UploadError)
      return Response.json({ error: error.code }, { status: error.code === "not_found" ? 404 : 400 });
    if (error instanceof InsufficientCredits)
      return Response.json({ error: "insufficient_credits", balance: error.balance }, { status: 402 });
    if (error instanceof GenerationError)
      return Response.json({ error: error.code }, { status: error.code === "not_found" ? 404 : 400 });
    if (error instanceof TourError)
      return Response.json({ error: error.code }, { status: error.code === "not_found" ? 404 : 400 });
    if (error instanceof BillingError)
      return Response.json(
        { error: error.code },
        {
          status:
            error.code === "not_found"
              ? 404
              : error.code === "unavailable" || error.code === "provider_error"
                ? 503
                : 400,
        },
      );
    if (error instanceof ZodError) return Response.json({ error: "invalid_input" }, { status: 400 });
    if (error instanceof SyntaxError) return Response.json({ error: "invalid_json" }, { status: 400 });
    throw error;
  }
}

export const notFound = () => Response.json({ error: "not_found" }, { status: 404 });
