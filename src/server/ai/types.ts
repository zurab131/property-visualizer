import type { PhotoIssue, TargetStage } from "@/config/generation";
import type { Plan } from "@/lib/floorplan/schema";

/** Every provider call reports who did it and what it cost us, for the cost log. */
export interface AiCallMeta {
  provider: string;
  model: string;
  costUsd: number;
}

export interface RenovationRequest {
  image: Buffer;
  /** Public or data URL of the same image, for providers that fetch it */
  imageUrl?: string;
  prompt: string;
  variants: number;
  hd: boolean;
  /** Width / height of the source, to keep the frame */
  aspectRatio: number;
}

/** Edits a photo of an empty room into finished interiors. */
export interface ImageEditProvider {
  readonly name: string;
  readonly model: string;
  /** Paid providers count towards the daily spend limit. */
  readonly paid: boolean;
  estimateCostUsd(request: { variants: number; hd: boolean }): number;
  renovate(request: RenovationRequest): Promise<AiCallMeta & { images: Buffer[] }>;
}

export interface RoomAnalysis {
  /** living | bedroom | kitchen | bathroom | hallway | balcony | other | unknown */
  roomType: string;
  /** bare_shell | white_box | pre_finish | finished | unknown */
  stage: TargetStage | "bare_shell" | "unknown";
  issues: PhotoIssue[];
  windows?: number;
  doors?: number;
}

/** Understands a room photo (type, finish stage, photo quality). */
export interface VisionProvider {
  readonly name: string;
  readonly paid: boolean;
  analyzeRoom(image: Buffer): Promise<AiCallMeta & { analysis: RoomAnalysis }>;
}

/** Reads a floor plan image into an editable plan (metres; calibrated afterwards if needed). */
export interface FloorplanParser {
  readonly name: string;
  readonly paid: boolean;
  parse(image: Buffer): Promise<AiCallMeta & { plan: Plan }>;
}

export interface AiProviders {
  imageEdit: ImageEditProvider;
  vision: VisionProvider;
  floorplan?: FloorplanParser;
}

/** A provider failure that is worth retrying (timeouts, rate limits, 5xx). */
export class RetryableAiError extends Error {}
