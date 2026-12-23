import { CanvasTexture, RepeatWrapping, SRGBColorSpace, type Texture } from "three";
import type { FloorPattern } from "@/config/finishes";

/** Deterministic pseudo-random numbers, so a texture looks the same on every load. */
function random(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 10_000) / 10_000;
  };
}

function shade(hex: string, amount: number) {
  const n = parseInt(hex.replace("#", ""), 16);
  const ch = (shift: number) => Math.max(0, Math.min(255, ((n >> shift) & 255) + Math.round(amount * 255)));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

const cache = new Map<string, Texture>();

/**
 * A small canvas texture covering `metres` × `metres` of floor; repeats seamlessly.
 * UVs of the floor are in metres, so `repeat = 1 / metres`.
 */
export function floorTexture(pattern: FloorPattern, color: string): Texture {
  const key = `${pattern}:${color}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const rnd = random(color.split("").reduce((s, c) => s * 31 + c.charCodeAt(0), 7));
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, size, size);
  let metres = 2;

  if (pattern === "wood") {
    // 8 rows of planks per 1.44 m (each 0.18 m wide, 1.44 m long), staggered joints, fine grain.
    metres = 1.44;
    const rows = 8;
    const h = size / rows;
    for (let r = 0; r < rows; r++) {
      const offset = (r * 0.37 + rnd() * 0.2) * size;
      for (let k = -1; k < 1; k++) {
        const x = offset + k * size;
        ctx.fillStyle = shade(color, (rnd() - 0.5) * 0.07);
        ctx.fillRect(x, r * h, size, h);
        ctx.globalAlpha = 0.18;
        for (let g = 0; g < 5; g++) {
          ctx.strokeStyle = shade(color, -0.05 - rnd() * 0.05);
          ctx.beginPath();
          const y = r * h + 2 + rnd() * (h - 4);
          ctx.moveTo(x, y);
          ctx.bezierCurveTo(x + size * 0.3, y + 1.5, x + size * 0.7, y - 1.5, x + size, y);
          ctx.stroke();
        }
        ctx.globalAlpha = 0.5;
        ctx.fillStyle = shade(color, -0.12);
        ctx.fillRect(x, r * h, 1, h);
        ctx.globalAlpha = 1;
      }
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = shade(color, -0.1);
      ctx.fillRect(0, r * h, size, 1);
      ctx.globalAlpha = 1;
    }
  } else if (pattern === "stone" || pattern === "tile") {
    // Large porcelain (2 × 2 slabs of 0.6 m) or small tiles (4 × 4 of 0.3 m).
    const n = pattern === "stone" ? 2 : 4;
    metres = pattern === "stone" ? 1.2 : 1.2;
    const cell = size / n;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        ctx.fillStyle = shade(color, (rnd() - 0.5) * 0.04);
        ctx.fillRect(i * cell, j * cell, cell, cell);
      }
    }
    ctx.fillStyle = shade(color, -0.12);
    for (let i = 0; i < n; i++) {
      ctx.fillRect(i * cell, 0, 1.5, size);
      ctx.fillRect(0, i * cell, size, 1.5);
    }
  } else {
    // Screed / polished concrete: speckles.
    metres = 2;
    const count = pattern === "screed" ? 2600 : 900;
    for (let i = 0; i < count; i++) {
      ctx.fillStyle = shade(color, (rnd() - 0.5) * (pattern === "screed" ? 0.16 : 0.08));
      ctx.globalAlpha = 0.6;
      const r = rnd() * 2 + 0.5;
      ctx.fillRect(rnd() * size, rnd() * size, r, r);
    }
    ctx.globalAlpha = 1;
  }

  const texture = new CanvasTexture(canvas);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.repeat.set(1 / metres, 1 / metres);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  cache.set(key, texture);
  return texture;
}
