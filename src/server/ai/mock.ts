import "server-only";
import sharp from "sharp";
import type { ImageEditProvider, VisionProvider } from "./types";

const latency = () => Number(process.env.MOCK_AI_LATENCY_MS ?? 600);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const tints = ["#d9c7a8", "#b7c4b0", "#c9b8b0", "#aab8c4"];

/**
 * Free stand-in for image editing: returns the photo with a warm colour grade, a different
 * tint per variant and a "preview" label — enough to build and test the whole flow.
 */
export const mockImageEdit: ImageEditProvider = {
  name: "mock",
  paid: false,
  estimateCostUsd: () => 0,
  async renovate({ image, variants, hd }) {
    await sleep(latency());
    const size = hd ? 2048 : 1280;
    const resized = await sharp(image)
      .rotate()
      .resize({ width: size, height: size, fit: "inside", withoutEnlargement: true })
      .toBuffer({ resolveWithObject: true });
    const { width, height } = resized.info;
    const base = sharp(resized.data);
    const images = await Promise.all(
      Array.from({ length: variants }, async (_, i) => {
        const text = `PREVIEW ${i + 1}/${variants}`;
        const fontSize = Math.max(14, Math.round(width / 50));
        const boxWidth = Math.round(fontSize * 7.5);
        const boxHeight = Math.round(fontSize * 2.2);
        const label = Buffer.from(
          `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
            <rect x="${width - boxWidth - fontSize}" y="${height - boxHeight - fontSize}" width="${boxWidth}" height="${boxHeight}" rx="${boxHeight / 2}" fill="rgba(31,29,26,0.65)"/>
            <text x="${width - boxWidth / 2 - fontSize}" y="${height - fontSize - boxHeight / 2 + fontSize * 0.35}" font-family="sans-serif" font-size="${fontSize}" fill="#f4f1ea" text-anchor="middle">${text}</text>
          </svg>`,
        );
        return base
          .clone()
          .modulate({ brightness: 1.06, saturation: 0.85 })
          .composite([
            {
              input: { create: { width, height, channels: 4, background: tints[i % tints.length]! } },
              blend: "soft-light",
            },
            { input: label },
          ])
          .jpeg({ quality: 85, mozjpeg: true })
          .toBuffer();
      }),
    );
    return { images, provider: "mock", model: "mock-renovation-1", costUsd: 0 };
  },
};

export const mockVision: VisionProvider = {
  name: "mock",
  paid: false,
  async analyzeRoom(image) {
    const stats = await sharp(image).stats();
    const brightness = stats.channels.slice(0, 3).reduce((s, c) => s + c.mean, 0) / 3;
    const { width = 0 } = await sharp(image).metadata();
    return {
      analysis: {
        roomType: "living",
        stage: "bare_shell",
        quality: width < 640 ? "too_small" : brightness < 60 ? "dark" : "good",
      },
      provider: "mock",
      model: "mock-vision-1",
      costUsd: 0,
    };
  },
};
