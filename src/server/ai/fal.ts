import "server-only";
import sharp from "sharp";
import { EDIT_INPUT_LONG_SIDE, editModel, type EditModel } from "@/config/ai-models";
import { RetryableAiError, type ImageEditProvider } from "./types";

const QUEUE = "https://queue.fal.run";
const POLL_MS = 1500;
const TIMEOUT_MS = 150_000;

type QueueStatus = { status: "IN_QUEUE" | "IN_PROGRESS" | "COMPLETED"; request_id?: string };
type EditOutput = { images?: { url: string; content_type?: string }[] };

function key() {
  const value = process.env.FAL_KEY;
  if (!value) throw new Error("FAL_KEY is not set: paid image editing is off");
  return value;
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: { Authorization: `Key ${key()}`, "Content-Type": "application/json", ...init?.headers },
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    throw new RetryableAiError(`fal request failed: ${(error as Error).message}`);
  }
  if (res.status === 429 || res.status >= 500) throw new RetryableAiError(`fal ${res.status}`);
  if (!res.ok) throw new Error(`fal ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return (await res.json()) as T;
}

/** Submits to fal's queue and waits for the result (the worker can afford to wait). */
async function run(endpoint: string, input: Record<string, unknown>) {
  const submitted = await call<{ request_id: string; status_url: string; response_url: string }>(
    `${QUEUE}/${endpoint}`,
    { method: "POST", body: JSON.stringify(input) },
  );
  const until = Date.now() + TIMEOUT_MS;
  while (Date.now() < until) {
    const status = await call<QueueStatus>(submitted.status_url);
    if (status.status === "COMPLETED") return call<EditOutput>(submitted.response_url);
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
  throw new RetryableAiError("fal timed out");
}

/** Results come back inline (sync_mode) as data URIs; plain URLs are fetched as a fallback. */
async function download(url: string) {
  const inline = /^data:[^;,]+;base64,([\s\S]*)$/.exec(url);
  if (inline) return Buffer.from(inline[1]!, "base64");
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new RetryableAiError(`fal image download ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/** Our image as a data URI, downscaled: smaller uploads, lower per-megapixel prices. */
async function inputImage(image: Buffer) {
  const { data, info } = await sharp(image)
    .rotate()
    .resize({
      width: EDIT_INPUT_LONG_SIDE,
      height: EDIT_INPUT_LONG_SIDE,
      fit: "inside",
      withoutEnlargement: true,
    })
    .jpeg({ quality: 90 })
    .toBuffer({ resolveWithObject: true });
  return {
    uri: `data:image/jpeg;base64,${data.toString("base64")}`,
    megapixels: (info.width * info.height) / 1e6,
  };
}

function aspect(ratio: number) {
  const options: [string, number][] = [
    ["16:9", 16 / 9],
    ["3:2", 3 / 2],
    ["4:3", 4 / 3],
    ["1:1", 1],
    ["3:4", 3 / 4],
    ["2:3", 2 / 3],
    ["9:16", 9 / 16],
  ];
  return options.reduce((best, o) => (Math.abs(o[1] - ratio) < Math.abs(best[1] - ratio) ? o : best))[0];
}

export function falImageEdit(modelId: string): ImageEditProvider {
  const model: EditModel | undefined = editModel(modelId);
  if (!model) throw new Error(`Unknown image edit model "${modelId}"`);
  const typicalInputMp = 1.9; // 1600×1200
  return {
    name: "fal",
    model: model.id,
    paid: true,
    estimateCostUsd: ({ variants, hd }) => model.cost({ variants, hd, inputMegapixels: typicalInputMp }),
    async renovate({ image, prompt, variants, hd, aspectRatio }) {
      const input = await inputImage(image);
      // sync_mode: images come back inside the response, so only queue.fal.run must be reachable.
      const common = { prompt, image_urls: [input.uri], output_format: "jpeg", sync_mode: true };
      const outputs: EditOutput[] = model.multiImage
        ? [
            await run(model.id, {
              ...common,
              num_images: variants,
              resolution: hd ? "2K" : "1K",
              aspect_ratio: aspect(aspectRatio),
            }),
          ]
        : await Promise.all(
            Array.from({ length: variants }, () => run(model.id, { ...common, image_size: "auto" })),
          );
      const urls = outputs.flatMap((o) => o.images ?? []).map((i) => i.url);
      if (urls.length === 0) throw new Error("fal returned no images");
      const images = await Promise.all(urls.slice(0, variants).map(download));
      return {
        images,
        provider: "fal",
        model: model.id,
        costUsd: model.cost({ variants: images.length, hd, inputMegapixels: input.megapixels }),
      };
    },
  };
}
