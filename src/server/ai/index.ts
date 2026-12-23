import "server-only";
import { DEFAULT_EDIT_MODEL } from "@/config/ai-models";
import { falImageEdit } from "./fal";
import { geminiVision } from "./gemini";
import { mockImageEdit, mockVision } from "./mock";
import { parsePlanLocally } from "@/server/floorplan/local-parser";
import { geminiFloorplan } from "./gemini-floorplan";
import type { AiProviders, FloorplanParser, ImageEditProvider, VisionProvider } from "./types";

const localFloorplan: FloorplanParser = {
  name: "local",
  paid: false,
  async parse(image) {
    const { plan } = await parsePlanLocally(image);
    return { plan, provider: "local", model: "local-walls-1", costUsd: 0 };
  },
};

let override: AiProviders | null = null;

/**
 * AI_PROVIDER=mock (default, free) | fal — image editing; IMAGE_EDIT_MODEL picks the fal model.
 * VISION_PROVIDER=mock (default, free) | gemini — photo analysis.
 * Paid providers also need their key (FAL_KEY, GEMINI_API_KEY) and every call lands in the cost log.
 */
export function getAi(): Required<AiProviders> {
  if (override) return { floorplan: localFloorplan, ...override };
  return { imageEdit: imageEditProvider(), vision: visionProvider(), floorplan: floorplanParser() };
}

/** FLOORPLAN_PROVIDER=local (default, free, clean drawings) | gemini (paid, also reads labels). */
function floorplanParser(): FloorplanParser {
  const provider = process.env.FLOORPLAN_PROVIDER ?? "local";
  if (provider === "local") return localFloorplan;
  if (provider === "gemini") return geminiFloorplan;
  throw new Error(`FLOORPLAN_PROVIDER "${provider}" is not supported`);
}

function imageEditProvider(): ImageEditProvider {
  const provider = process.env.AI_PROVIDER ?? "mock";
  if (provider === "mock") return mockImageEdit;
  if (provider === "fal") return falImageEdit(process.env.IMAGE_EDIT_MODEL ?? DEFAULT_EDIT_MODEL);
  throw new Error(`AI_PROVIDER "${provider}" is not supported`);
}

function visionProvider(): VisionProvider {
  const provider = process.env.VISION_PROVIDER ?? "mock";
  if (provider === "mock") return mockVision;
  if (provider === "gemini") return geminiVision;
  throw new Error(`VISION_PROVIDER "${provider}" is not supported`);
}

/** Tests swap providers (paid or failing stand-ins). */
export function setAiForTests(providers: AiProviders | null) {
  override = providers;
}

export type * from "./types";
export { RetryableAiError } from "./types";
