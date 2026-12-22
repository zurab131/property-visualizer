import "server-only";
import sharp from "sharp";
import { photoIssues, type PhotoIssue } from "@/config/generation";
import { photoQuality } from "./image-metrics";
import { RetryableAiError, type RoomAnalysis, type VisionProvider } from "./types";

/**
 * Photo analysis with Gemini (structured JSON). Prices per 1M tokens are configurable because they
 * change; defaults are the standard Flash prices from 2027-01-01 (checked 2026-12-22:
 * introductory $0.75 / $3.75 until 2026-12-31, then $1.50 / $7.50).
 */
const model = () => process.env.VISION_MODEL ?? "gemini-flash-latest";
const priceIn = () => Number(process.env.VISION_PRICE_IN_PER_M ?? 1.5);
const priceOut = () => Number(process.env.VISION_PRICE_OUT_PER_M ?? 7.5);

const schema = {
  type: "OBJECT",
  properties: {
    roomType: {
      type: "STRING",
      enum: ["living", "bedroom", "kitchen", "bathroom", "hallway", "balcony", "other"],
    },
    stage: { type: "STRING", enum: ["bare_shell", "white_box", "pre_finish", "finished", "unknown"] },
    isRoomInterior: { type: "BOOLEAN" },
    windows: { type: "INTEGER" },
    doors: { type: "INTEGER" },
  },
  required: ["roomType", "stage", "isRoomInterior", "windows", "doors"],
};

const instruction =
  "You look at one photo of an apartment under construction or renovation. Classify the room type and " +
  "its current finish stage (bare_shell: raw concrete/brick; white_box: plastered white walls, screed floor; " +
  "pre_finish: ready for finishing with wiring; finished: furnished or fully finished). Count visible windows " +
  "and doors. isRoomInterior is false for exteriors, documents, plans or close-ups of objects.";

type GeminiResponse = {
  candidates?: { content?: { parts?: { text?: string }[] } }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
};

export const geminiVision: VisionProvider = {
  name: "gemini",
  paid: true,
  async analyzeRoom(image) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw new Error("GEMINI_API_KEY is not set: paid photo analysis is off");
    const small = await sharp(image)
      .rotate()
      .resize({ width: 1024, height: 1024, fit: "inside" })
      .jpeg({ quality: 85 })
      .toBuffer();
    let res: Response;
    try {
      res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model()}:generateContent`,
        {
          method: "POST",
          headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: instruction },
                  { inline_data: { mime_type: "image/jpeg", data: small.toString("base64") } },
                ],
              },
            ],
            generationConfig: {
              responseMimeType: "application/json",
              responseSchema: schema,
              temperature: 0,
            },
          }),
          signal: AbortSignal.timeout(30_000),
        },
      );
    } catch (error) {
      throw new RetryableAiError(`gemini request failed: ${(error as Error).message}`);
    }
    if (res.status === 429 || res.status >= 500) throw new RetryableAiError(`gemini ${res.status}`);
    if (!res.ok) throw new Error(`gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const body = (await res.json()) as GeminiResponse;
    const text = body.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
    const parsed = JSON.parse(text) as {
      roomType?: string;
      stage?: RoomAnalysis["stage"];
      isRoomInterior?: boolean;
      windows?: number;
      doors?: number;
    };
    const usage = body.usageMetadata ?? {};
    const costUsd =
      ((usage.promptTokenCount ?? 0) * priceIn() +
        ((usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0)) * priceOut()) /
      1e6;
    const issues: PhotoIssue[] = await photoQuality(image);
    if (parsed.isRoomInterior === false) issues.push("not_a_room");
    return {
      analysis: {
        roomType: parsed.roomType ?? "unknown",
        stage: parsed.stage ?? "unknown",
        issues: issues.filter((i) => photoIssues.includes(i)),
        windows: parsed.windows,
        doors: parsed.doors,
      },
      provider: "gemini",
      model: model(),
      costUsd,
    };
  },
};
