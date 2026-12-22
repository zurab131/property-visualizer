import "server-only";
import sharp from "sharp";
import type { PhotoIssue } from "@/config/generation";

const WIDTH = 256;

/** Grayscale pixels at a fixed small width (both images must share the frame). */
async function gray(image: Buffer, width = WIDTH, height?: number) {
  const { data, info } = await sharp(image)
    .rotate()
    .resize({ width, height, fit: height ? "fill" : "inside" })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** Sobel gradient magnitude per pixel. */
function gradients({ data, width, height }: { data: Buffer; width: number; height: number }) {
  const out = new Float32Array(width * height);
  const at = (x: number, y: number) => data[y * width + x]!;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const gx =
        at(x + 1, y - 1) +
        2 * at(x + 1, y) +
        at(x + 1, y + 1) -
        at(x - 1, y - 1) -
        2 * at(x - 1, y) -
        at(x - 1, y + 1);
      const gy =
        at(x - 1, y + 1) +
        2 * at(x, y + 1) +
        at(x + 1, y + 1) -
        at(x - 1, y - 1) -
        2 * at(x, y - 1) -
        at(x + 1, y - 1);
      out[y * width + x] = Math.hypot(gx, gy);
    }
  }
  return out;
}

function percentile(values: Float32Array, p: number) {
  const sorted = Float32Array.from(values).sort();
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]!;
}

/** Pixels that are clearly edges: among the strongest `share` and above an absolute floor. */
function edgeMask(magnitude: Float32Array, share: number, floor = 60) {
  const threshold = Math.max(floor, percentile(magnitude, 1 - share));
  return magnitude.map((m) => (m >= threshold ? 1 : 0));
}

function dilate(mask: Float32Array, width: number, height: number, radius: number) {
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!mask[y * width + x]) continue;
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < width && ny < height) out[ny * width + nx] = 1;
        }
      }
    }
  }
  return out;
}

/**
 * How much of the source's structure (walls, window and door frames, ceiling lines) survives in
 * the result: the share of the source's strongest edges that still have an edge nearby.
 * 1 = all kept. null = the source has too little structure to judge (plain test images).
 * Furniture adds edges and may hide some floor lines, so the bar is well below 1.
 */
export async function geometryScore(source: Buffer, result: Buffer): Promise<number | null> {
  const a = await gray(source);
  const b = await gray(result, a.width, a.height);
  const sourceEdges = edgeMask(gradients(a), 0.1);
  const total = sourceEdges.reduce((s, v) => s + v, 0);
  if (total < a.width * a.height * 0.01) return null;
  const resultEdges = dilate(edgeMask(gradients(b), 0.2, 40), b.width, b.height, 2);
  let kept = 0;
  for (let i = 0; i < sourceEdges.length; i++) if (sourceEdges[i] && resultEdges[i]) kept++;
  return kept / total;
}

/** GEOMETRY_MIN_SCORE (default 0.5): below it a result is regenerated, then refunded. */
export function geometryMinScore() {
  const value = Number(process.env.GEOMETRY_MIN_SCORE ?? 0.5);
  return Number.isFinite(value) ? value : 0.5;
}

/** Cheap local checks every photo gets, whatever the vision provider: too dark, blurry, too small. */
export async function photoQuality(image: Buffer): Promise<PhotoIssue[]> {
  const { width = 0, height = 0 } = await sharp(image).metadata();
  const issues: PhotoIssue[] = [];
  if (Math.min(width, height) < 600) issues.push("too_small");
  const g = await gray(image, 512);
  const mean = g.data.reduce((s, v) => s + v, 0) / g.data.length;
  if (mean < 55) issues.push("dark");
  // Variance of the Laplacian: low on blurry photos, but also on plain walls, so only flag
  // when the photo has some structure and it is soft.
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  for (let y = 1; y < g.height - 1; y++) {
    for (let x = 1; x < g.width - 1; x++) {
      const i = y * g.width + x;
      const lap =
        g.data[i - 1]! + g.data[i + 1]! + g.data[i - g.width]! + g.data[i + g.width]! - 4 * g.data[i]!;
      sum += lap;
      sumSq += lap * lap;
      n++;
    }
  }
  const variance = sumSq / n - (sum / n) ** 2;
  const spread = Math.sqrt(g.data.reduce((s, v) => s + (v - mean) ** 2, 0) / g.data.length);
  if (spread > 25 && variance < 30) issues.push("blurry");
  return issues;
}
