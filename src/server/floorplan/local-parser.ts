import "server-only";
import sharp from "sharp";
import type { Opening, Plan, Point, Room, Wall } from "@/lib/floorplan/schema";
import { round } from "@/lib/floorplan/geometry";

/**
 * Free, local floor-plan recognition for clean architectural drawings (no AI):
 *  1. thick dark strokes are walls; thin ones (text, door arcs, dimension lines) are dropped;
 *  2. walls become horizontal/vertical centre lines with a thickness;
 *  3. gaps between collinear walls become openings: doors inside, windows on the outline;
 *  4. closed areas between walls become rooms (polygons along the inner wall faces).
 * Works on straight (axis-aligned) walls; everything else is fixed in the editor.
 * The result is in provisional metres; calibration (total area or a wall length) sets the scale.
 */

const MAX_SIDE = 1600;
const DARK = 110;
/**
 * Pixel thresholds, scaled to the drawing: `ref` is the thickness of the main (outer) walls,
 * the most common stroke width among dark pixels. Thin lines (text, door leaves, dimensions)
 * are much thinner than walls at any resolution.
 */
interface Limits {
  minThickness: number;
  maxThickness: number;
  minLength: number;
  minGap: number;
  maxGap: number;
}

function limitsFor(ref: number): Limits {
  const minThickness = Math.max(3, Math.round(ref * 0.22));
  return {
    minThickness,
    maxThickness: Math.max(12, Math.round(ref * 2)),
    minLength: Math.max(16, Math.round(ref * 1.2)),
    // Openings: from ~0.5 m to ~3 m when outer walls are ~0.3 m thick.
    minGap: Math.max(10, Math.round(ref * 1.5)),
    maxGap: Math.max(60, Math.round(ref * 11)),
  };
}

/** Most common stroke width (min of horizontal / vertical dark run) over dark pixels. */
function referenceThickness(dark: Uint8Array, h: Uint16Array, v: Uint16Array) {
  const counts = new Map<number, number>();
  for (let i = 0; i < dark.length; i++) {
    if (!dark[i]) continue;
    const t = Math.min(h[i]!, v[i]!);
    // Weight by thickness: a wall of width t contributes t pixels per unit length, a line 1.
    if (t >= 3) counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  let best = 8;
  let bestCount = 0;
  for (const [t, c] of counts) {
    if (c > bestCount || (c === bestCount && t > best)) {
      best = t;
      bestCount = c;
    }
  }
  return best;
}
/** Typical outer wall thickness, used for the provisional scale until calibration. */
const ASSUMED_OUTER_WALL_M = 0.3;

interface Band {
  /** across: rows (horizontal) or columns (vertical) */
  a0: number;
  a1: number;
  /** along */
  s0: number;
  s1: number;
}

interface RawWall {
  horizontal: boolean;
  /** centre line position across, in pixels (pixel-edge coordinates) */
  at: number;
  s0: number;
  s1: number;
  thickness: number;
  openings: { s0: number; s1: number }[];
}

export interface ParsedPlan {
  plan: Plan;
  /** Size of the normalized image the coordinates refer to */
  width: number;
  height: number;
}

async function load(image: Buffer) {
  const { data, info } = await sharp(image, { limitInputPixels: 100_000_000 })
    .rotate()
    .flatten({ background: "#ffffff" })
    .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** Run length of dark pixels through each pixel, horizontally and vertically. */
function runLengths(dark: Uint8Array, width: number, height: number) {
  const h = new Uint16Array(width * height);
  const v = new Uint16Array(width * height);
  for (let y = 0; y < height; y++) {
    let x = 0;
    while (x < width) {
      if (!dark[y * width + x]) {
        x++;
        continue;
      }
      let end = x;
      while (end < width && dark[y * width + end]) end++;
      for (let i = x; i < end; i++) h[y * width + i] = Math.min(65535, end - x);
      x = end;
    }
  }
  for (let x = 0; x < width; x++) {
    let y = 0;
    while (y < height) {
      if (!dark[y * width + x]) {
        y++;
        continue;
      }
      let end = y;
      while (end < height && dark[end * width + x]) end++;
      for (let i = y; i < end; i++) v[i * width + x] = Math.min(65535, end - y);
      y = end;
    }
  }
  return { h, v };
}

/** Groups runs of wall pixels along one direction into bands (one band ≈ one straight wall). */
function bands(mask: Uint8Array, width: number, height: number, horizontal: boolean, limits: Limits): Band[] {
  const lines = horizontal ? height : width;
  const along = horizontal ? width : height;
  const at = (line: number, s: number) => (horizontal ? mask[line * width + s] : mask[s * width + line]);
  const done: Band[] = [];
  let open: Band[] = [];
  for (let line = 0; line < lines; line++) {
    const runs: [number, number][] = [];
    let s = 0;
    while (s < along) {
      if (!at(line, s)) {
        s++;
        continue;
      }
      let end = s;
      while (end < along && at(line, end)) end++;
      if (end - s >= limits.minLength) runs.push([s, end - 1]);
      s = end;
    }
    const next: Band[] = [];
    for (const [r0, r1] of runs) {
      const match = open.find((b) => {
        const overlap = Math.min(b.s1, r1) - Math.max(b.s0, r0);
        // Both runs must cover nearly the same span: a short run is a crossing wall, not this one.
        return overlap >= 0.7 * Math.max(b.s1 - b.s0, r1 - r0);
      });
      if (match) {
        open = open.filter((b) => b !== match);
        next.push({ a0: match.a0, a1: line, s0: Math.min(match.s0, r0), s1: Math.max(match.s1, r1) });
      } else {
        next.push({ a0: line, a1: line, s0: r0, s1: r1 });
      }
    }
    done.push(...open);
    open = next;
  }
  done.push(...open);
  return done.filter((b) => {
    const thickness = b.a1 - b.a0 + 1;
    const length = b.s1 - b.s0 + 1;
    return (
      thickness >= limits.minThickness - 1 &&
      thickness <= limits.maxThickness &&
      length >= limits.minLength &&
      length >= 2 * thickness
    );
  });
}

function toWalls(list: Band[], horizontal: boolean): RawWall[] {
  return list.map((b) => ({
    horizontal,
    at: (b.a0 + b.a1 + 1) / 2,
    s0: b.s0,
    s1: b.s1 + 1,
    thickness: b.a1 - b.a0 + 1,
    openings: [],
  }));
}

/** Joins collinear pieces of one wall separated by a door or window gap. */
function joinGaps(walls: RawWall[], limits: Limits) {
  // Pieces of one wall line can be a pixel apart across; group them first, then walk along.
  const byAt = [...walls].sort((a, b) => a.at - b.at);
  const lines: RawWall[][] = [];
  for (const wall of byAt) {
    const line = lines.at(-1);
    if (line && wall.at - line[0]!.at <= 2.5) line.push(wall);
    else lines.push([wall]);
  }
  const out: RawWall[] = [];
  for (const line of lines) {
    line.sort((a, b) => a.s0 - b.s0);
    let current: RawWall | null = null;
    for (const wall of line) {
      const gap = current ? wall.s0 - current.s1 : -1;
      if (
        current &&
        Math.abs(current.thickness - wall.thickness) <= Math.max(3, current.thickness * 0.3) &&
        gap >= Math.max(limits.minGap, 2 * current.thickness) &&
        gap <= limits.maxGap
      ) {
        current.openings.push({ s0: current.s1, s1: wall.s0 }, ...wall.openings);
        current.s1 = wall.s1;
        current.thickness = Math.max(current.thickness, wall.thickness);
      } else {
        current = { ...wall, openings: [...wall.openings] };
        out.push(current);
      }
    }
  }
  return out;
}

/** Moves wall ends from the outer face of a crossing wall to its centre line, so walls meet. */
function snapEnds(walls: RawWall[]) {
  for (const wall of walls) {
    const crossing = walls.filter((w) => w.horizontal !== wall.horizontal);
    for (const end of ["s0", "s1"] as const) {
      const pos = wall[end];
      const hit = crossing.find(
        (c) =>
          Math.abs(c.at - pos) <= c.thickness + 1 &&
          wall.at >= c.s0 - wall.thickness &&
          wall.at <= c.s1 + wall.thickness,
      );
      if (hit) wall[end] = hit.at;
    }
  }
}

function fill(mask: Uint8Array, wall: RawWall, width: number, height: number, value = 1) {
  const half = wall.thickness / 2;
  const a0 = Math.max(0, Math.floor(wall.at - half));
  const a1 = Math.min((wall.horizontal ? height : width) - 1, Math.ceil(wall.at + half) - 1);
  for (const o of wall.openings) {
    for (let a = a0; a <= a1; a++) {
      for (
        let s = Math.max(0, Math.floor(o.s0));
        s < Math.min(wall.horizontal ? width : height, Math.ceil(o.s1));
        s++
      ) {
        mask[wall.horizontal ? a * width + s : s * width + a] = value;
      }
    }
  }
}

/** 4-connected flood fill from the given seeds over cells where `free` is 1; returns a label array. */
function flood(
  free: Uint8Array,
  width: number,
  height: number,
  seeds: number[],
  label: Int32Array,
  id: number,
) {
  const stack = [...seeds.filter((i) => free[i] && label[i] === 0)];
  for (const i of stack) label[i] = id;
  let count = stack.length;
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % width;
    const y = (i - x) / width;
    const next = [
      x > 0 ? i - 1 : -1,
      x < width - 1 ? i + 1 : -1,
      y > 0 ? i - width : -1,
      y < height - 1 ? i + width : -1,
    ];
    for (const n of next) {
      if (n >= 0 && free[n] && label[n] === 0) {
        label[n] = id;
        count++;
        stack.push(n);
      }
    }
  }
  return count;
}

/** Outer boundary of one labelled region as a polygon on pixel corners (clockwise on screen). */
function trace(label: Int32Array, width: number, height: number, id: number, start: number): Point[] {
  const inside = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < width && y < height && label[y * width + x] === id;
  const key = (x: number, y: number) => y * (width + 1) + x;
  // Directed edges with the region on the right-hand side (y axis down).
  const edges = new Map<number, number[]>();
  const add = (x0: number, y0: number, x1: number, y1: number) => {
    const k = key(x0, y0);
    const list = edges.get(k);
    if (list) list.push(key(x1, y1));
    else edges.set(k, [key(x1, y1)]);
  };
  for (let i = 0; i < label.length; i++) {
    if (label[i] !== id) continue;
    const x = i % width;
    const y = (i - x) / width;
    if (!inside(x, y - 1)) add(x, y, x + 1, y);
    if (!inside(x + 1, y)) add(x + 1, y, x + 1, y + 1);
    if (!inside(x, y + 1)) add(x + 1, y + 1, x, y + 1);
    if (!inside(x - 1, y)) add(x, y + 1, x, y);
  }
  const decode = (k: number) => ({ x: k % (width + 1), y: Math.floor(k / (width + 1)) });
  const sx = start % width;
  const sy = (start - sx) / width;
  const first = key(sx, sy);
  const points: Point[] = [];
  let current = first;
  let prev = decode(first);
  let heading = { x: -1, y: 0 };
  for (let guard = 0; guard < label.length * 4; guard++) {
    const here = decode(current);
    points.push(here);
    const options = edges.get(current);
    if (!options?.length) break;
    // At a pinch point prefer the right turn, then straight, then left.
    const score = (k: number) => {
      const p = decode(k);
      const d = { x: p.x - here.x, y: p.y - here.y };
      const cross = heading.x * d.y - heading.y * d.x;
      return cross > 0 ? 0 : cross === 0 ? 1 : 2;
    };
    options.sort((a, b) => score(a) - score(b));
    const next = options.shift()!;
    prev = here;
    const p = decode(next);
    heading = { x: p.x - prev.x, y: p.y - prev.y };
    current = next;
    if (current === first) break;
  }
  return simplify(points);
}

const EPSILON = 4;

function perpendicular(p: Point, a: Point, b: Point) {
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / len;
}

/** Douglas–Peucker on an open polyline. */
function reduce(points: Point[], epsilon: number): Point[] {
  if (points.length < 3) return points;
  let index = 0;
  let max = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const d = perpendicular(points[i]!, points[0]!, points.at(-1)!);
    if (d > max) {
      max = d;
      index = i;
    }
  }
  if (max <= epsilon) return [points[0]!, points.at(-1)!];
  return [
    ...reduce(points.slice(0, index + 1), epsilon).slice(0, -1),
    ...reduce(points.slice(index), epsilon),
  ];
}

/**
 * Turns the pixel staircase into a clean outline: drops spikes from door leaves and
 * anti-aliasing (≤ 4 px), then straightens nearly horizontal / vertical edges.
 */
function simplify(points: Point[]): Point[] {
  if (points.length < 4) return points;
  // Split the closed ring at the point farthest from the start, reduce both halves.
  let far = 0;
  let max = 0;
  points.forEach((p, i) => {
    const d = Math.hypot(p.x - points[0]!.x, p.y - points[0]!.y);
    if (d > max) {
      max = d;
      far = i;
    }
  });
  const ring = [
    ...reduce(points.slice(0, far + 1), EPSILON).slice(0, -1),
    ...reduce([...points.slice(far), points[0]!], EPSILON).slice(0, -1),
  ];
  // Straighten: each edge that is almost axis-aligned becomes exactly so.
  const out = ring.map((p) => ({ ...p }));
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < out.length; i++) {
      const a = out[i]!;
      const b = out[(i + 1) % out.length]!;
      const dx = Math.abs(b.x - a.x);
      const dy = Math.abs(b.y - a.y);
      if (dx <= EPSILON && dy > dx) b.x = a.x;
      else if (dy <= EPSILON && dx > dy) b.y = a.y;
    }
  }
  // Remove duplicates and points on a straight line.
  const unique = out.filter((p, i) => {
    const n = out[(i + 1) % out.length]!;
    return p.x !== n.x || p.y !== n.y;
  });
  return unique.filter((p, i) => {
    const a = unique[(i - 1 + unique.length) % unique.length]!;
    const b = unique[(i + 1) % unique.length]!;
    return !((a.x === p.x && p.x === b.x) || (a.y === p.y && p.y === b.y));
  });
}

export async function parsePlanLocally(image: Buffer): Promise<ParsedPlan> {
  const { data, width, height } = await load(image);
  const n = width * height;
  const dark = new Uint8Array(n);
  for (let i = 0; i < n; i++) dark[i] = data[i]! < DARK ? 1 : 0;
  const { h, v } = runLengths(dark, width, height);
  const reference = referenceThickness(dark, h, v);
  const limits = limitsFor(reference);
  const wallMask = new Uint8Array(n);
  for (let i = 0; i < n; i++) wallMask[i] = dark[i] && Math.min(h[i]!, v[i]!) >= limits.minThickness ? 1 : 0;

  let raw = [
    ...toWalls(bands(wallMask, width, height, true, limits), true),
    ...toWalls(bands(wallMask, width, height, false, limits), false),
  ];
  raw = [
    ...joinGaps(
      raw.filter((w) => w.horizontal),
      limits,
    ),
    ...joinGaps(
      raw.filter((w) => !w.horizontal),
      limits,
    ),
  ];

  // Rooms: walls plus bridged openings block; outside is what the image border reaches.
  const blocked = Uint8Array.from(wallMask);
  for (const wall of raw) fill(blocked, wall, width, height);
  const free = blocked.map((b) => (b ? 0 : 1));
  const label = new Int32Array(n);
  const border: number[] = [];
  for (let x = 0; x < width; x++) border.push(x, (height - 1) * width + x);
  for (let y = 0; y < height; y++) border.push(y * width, y * width + width - 1);
  flood(free, width, height, border, label, -1);

  const minRoomPixels = Math.max(400, n * 0.002);
  const regions: { id: number; start: number; pixels: number }[] = [];
  let id = 1;
  for (let i = 0; i < n; i++) {
    if (!free[i] || label[i] !== 0) continue;
    const pixels = flood(free, width, height, [i], label, id);
    if (pixels >= minRoomPixels) regions.push({ id, start: i, pixels });
    id++;
  }

  // Exterior walls: the outside region touches one of their faces.
  const outsideNear = (wall: RawWall) => {
    const probe = wall.thickness / 2 + 3;
    const samples = 9;
    let hits = 0;
    for (let k = 1; k < samples; k++) {
      const s = Math.round(wall.s0 + ((wall.s1 - wall.s0) * k) / samples);
      for (const side of [-1, 1]) {
        const a = Math.round(wall.at + side * probe);
        const x = wall.horizontal ? s : a;
        const y = wall.horizontal ? a : s;
        if (x < 0 || y < 0 || x >= width || y >= height) hits++;
        else if (label[y * width + x] === -1) hits++;
      }
    }
    return hits >= samples / 2;
  };

  snapEnds(raw);

  const outer = raw.filter((w) => w.thickness >= reference * 0.7).map((w) => w.thickness);
  const ppm = (outer.length ? Math.max(...outer) : reference) / ASSUMED_OUTER_WALL_M;
  // Origin: top-left of everything drawn.
  const originX = Math.min(...raw.map((w) => (w.horizontal ? w.s0 : w.at - w.thickness / 2)), width);
  const originY = Math.min(...raw.map((w) => (w.horizontal ? w.at - w.thickness / 2 : w.s0)), height);
  const m = (px: number, origin: number) => round((px - origin) / ppm);
  const pt = (x: number, y: number): Point => ({ x: m(x, originX), y: m(y, originY) });

  const walls: Wall[] = [];
  const openings: Opening[] = [];
  raw.forEach((wall, i) => {
    const exterior = outsideNear(wall);
    const id = `w${i + 1}`;
    const a = wall.horizontal ? pt(wall.s0, wall.at) : pt(wall.at, wall.s0);
    const b = wall.horizontal ? pt(wall.s1, wall.at) : pt(wall.at, wall.s1);
    walls.push({ id, a, b, thickness: round(wall.thickness / ppm), exterior });
    wall.openings.forEach((o, j) => {
      openings.push({
        id: `${id}o${j + 1}`,
        wallId: id,
        kind: exterior ? "window" : "door",
        offset: round((o.s0 - wall.s0) / ppm),
        width: round((o.s1 - o.s0) / ppm),
      });
    });
  });

  const rooms: Room[] = regions
    .sort((a, b) => a.start - b.start)
    .map((region, i) => ({
      id: `r${i + 1}`,
      name: `Room ${i + 1}`,
      type: "other" as const,
      polygon: trace(label, width, height, region.id, region.start).map((p) => pt(p.x, p.y)),
    }))
    .filter((room) => room.polygon.length >= 3);

  return {
    plan: {
      version: 1,
      ceilingHeight: 2.7,
      walls,
      openings,
      rooms,
      source: { width, height, pixelsPerMetre: ppm, originX, originY },
      calibration: { method: "none" },
    },
    width,
    height,
  };
}
