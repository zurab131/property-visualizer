import "server-only";
import { mockImageEdit, mockVision } from "./mock";
import type { AiProviders } from "./types";

let override: AiProviders | null = null;

/**
 * AI_PROVIDER=mock (default, free) | real. Real providers are wired in sprint 4 after the
 * benchmark, and only run when explicitly enabled — every paid call is logged with its cost.
 */
export function getAi(): AiProviders {
  if (override) return override;
  const provider = process.env.AI_PROVIDER ?? "mock";
  if (provider === "mock") return { imageEdit: mockImageEdit, vision: mockVision };
  throw new Error(`AI_PROVIDER "${provider}" is not configured yet`);
}

/** Tests swap providers (paid or failing stand-ins). */
export function setAiForTests(providers: AiProviders | null) {
  override = providers;
}

export type * from "./types";
export { RetryableAiError } from "./types";
