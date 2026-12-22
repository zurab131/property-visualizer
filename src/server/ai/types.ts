import type { Style, TargetStage } from "@/config/generation";

/** Every provider call reports who did it and what it cost us, for the cost log. */
export interface AiCallMeta {
  provider: string;
  model: string;
  costUsd: number;
}

export interface RenovationRequest {
  image: Buffer;
  variants: number;
  hd: boolean;
  stage: TargetStage;
  style: Style;
  prompt?: string;
}

/** Edits a photo of an empty room into finished interiors. */
export interface ImageEditProvider {
  readonly name: string;
  /** Paid providers count towards the daily spend limit. */
  readonly paid: boolean;
  estimateCostUsd(request: Omit<RenovationRequest, "image">): number;
  renovate(request: RenovationRequest): Promise<AiCallMeta & { images: Buffer[] }>;
}

export interface RoomAnalysis {
  roomType: string;
  stage: string;
  quality: "good" | "dark" | "blurry" | "too_small";
}

/** Understands a room photo (type, finish stage, photo quality). */
export interface VisionProvider {
  readonly name: string;
  readonly paid: boolean;
  analyzeRoom(image: Buffer): Promise<AiCallMeta & { analysis: RoomAnalysis }>;
}

export interface AiProviders {
  imageEdit: ImageEditProvider;
  vision: VisionProvider;
}

/** A provider failure that is worth retrying (timeouts, rate limits, 5xx). */
export class RetryableAiError extends Error {}
