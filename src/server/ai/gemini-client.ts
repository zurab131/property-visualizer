import "server-only";
import sharp from "sharp";
import { RetryableAiError } from "./types";

/**
 * One structured-JSON call to Gemini with an image. Prices per 1M tokens are configurable because
 * they change; defaults are the standard Flash prices from 2027-01-01 (checked 2026-12-22:
 * introductory $0.75 / $3.75 until 2026-12-31, then $1.50 / $7.50).
 */
export const geminiModel = () => process.env.VISION_MODEL ?? "gemini-flash-latest";
const priceIn = () => Number(process.env.VISION_PRICE_IN_PER_M ?? 1.5);
const priceOut = () => Number(process.env.VISION_PRICE_OUT_PER_M ?? 7.5);

type GeminiResponse = {
  candidates?: { content?: { parts?: { text?: string }[] } }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
};

export async function geminiJson<T>(image: Buffer, instruction: string, schema: object, longSide = 1024) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not set: paid analysis is off");
  const small = await sharp(image)
    .rotate()
    .resize({ width: longSide, height: longSide, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 88 })
    .toBuffer({ resolveWithObject: true });
  let res: Response;
  try {
    res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${geminiModel()}:generateContent`,
      {
        method: "POST",
        headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: instruction },
                { inline_data: { mime_type: "image/jpeg", data: small.data.toString("base64") } },
              ],
            },
          ],
          generationConfig: { responseMimeType: "application/json", responseSchema: schema, temperature: 0 },
        }),
        signal: AbortSignal.timeout(90_000),
      },
    );
  } catch (error) {
    throw new RetryableAiError(`gemini request failed: ${(error as Error).message}`);
  }
  if (res.status === 429 || res.status >= 500) throw new RetryableAiError(`gemini ${res.status}`);
  if (!res.ok) throw new Error(`gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const body = (await res.json()) as GeminiResponse;
  const text = body.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
  const usage = body.usageMetadata ?? {};
  const costUsd =
    ((usage.promptTokenCount ?? 0) * priceIn() +
      ((usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0)) * priceOut()) /
    1e6;
  return {
    data: JSON.parse(text) as T,
    costUsd,
    model: geminiModel(),
    /** Size of the image Gemini saw (its coordinates refer to it) */
    width: small.info.width,
    height: small.info.height,
  };
}
