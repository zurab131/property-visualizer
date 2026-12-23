import { bounds, centroid, polygonArea, wallLength } from "./geometry";
import type { Opening, Plan, Point, Room, RoomType } from "./schema";

/**
 * Pure 3D layout of a plan, independent of the renderer (unit-tested).
 * World axes: x = plan x, z = plan y, y = up; all sizes in metres.
 */

export const DOOR_HEIGHT = 2.1;
export const WINDOW_SILL = 0.9;
export const WINDOW_HEIGHT = 1.4;
export const EYE_HEIGHT = 1.6;
/** How close (m) the walker may come to a wall face */
export const BODY_RADIUS = 0.25;

export interface Block {
  kind: "wall" | "lintel" | "sill";
  wallId: string;
  exterior: boolean;
  /** Centre of the box */
  x: number;
  y: number;
  z: number;
  /** Along the wall, height, across the wall */
  length: number;
  height: number;
  depth: number;
  /** Rotation around the vertical axis (three.js convention) */
  rotationY: number;
}

export interface Pane {
  kind: "window" | "door";
  openingId: string;
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  depth: number;
  rotationY: number;
  /** Door hinge side: unit vector along the wall */
  along: { x: number; z: number };
}

const doorHeight = (o: Opening, ceiling: number) => Math.min(o.height ?? DOOR_HEIGHT, ceiling - 0.05);

function windowSpan(o: Opening, ceiling: number) {
  const sill = Math.min(o.sill ?? WINDOW_SILL, ceiling - 0.3);
  const top = Math.min(sill + (o.height ?? WINDOW_HEIGHT), ceiling - 0.05);
  return { sill, top };
}

/**
 * Splits every wall into boxes: solid parts at full height, and around each opening a lintel
 * above it (and a sill below a window). Walls are extended by half their thickness at both ends,
 * so corners close without gaps.
 */
export function buildWalls(plan: Plan) {
  const blocks: Block[] = [];
  const panes: Pane[] = [];
  const H = plan.ceilingHeight;
  for (const wall of plan.walls) {
    const length = wallLength(wall);
    if (length < 0.01) continue;
    const ux = (wall.b.x - wall.a.x) / length;
    const uz = (wall.b.y - wall.a.y) / length;
    const rotationY = -Math.atan2(uz, ux);
    const at = (s: number) => ({ x: wall.a.x + ux * s, z: wall.a.y + uz * s });
    const push = (kind: Block["kind"], s0: number, s1: number, y0: number, y1: number) => {
      if (s1 - s0 < 0.005 || y1 - y0 < 0.005) return;
      const mid = at((s0 + s1) / 2);
      blocks.push({
        kind,
        wallId: wall.id,
        exterior: wall.exterior,
        x: mid.x,
        y: (y0 + y1) / 2,
        z: mid.z,
        length: s1 - s0,
        height: y1 - y0,
        depth: wall.thickness,
        rotationY,
      });
    };

    const openings = plan.openings
      .filter((o) => o.wallId === wall.id)
      .map((o) => ({ ...o, s0: Math.max(0, o.offset), s1: Math.min(length, o.offset + o.width) }))
      .filter((o) => o.s1 - o.s0 > 0.05)
      .sort((a, b) => a.s0 - b.s0);

    let cursor = -wall.thickness / 2;
    for (const o of openings) {
      if (o.s0 < cursor) continue; // overlapping openings: keep the first
      push("wall", cursor, o.s0, 0, H);
      const mid = at((o.s0 + o.s1) / 2);
      const pane = {
        openingId: o.id,
        x: mid.x,
        z: mid.z,
        width: o.s1 - o.s0,
        rotationY,
        along: { x: ux, z: uz },
      };
      if (o.kind === "door") {
        const top = doorHeight(o, H);
        push("lintel", o.s0, o.s1, top, H);
        panes.push({ ...pane, kind: "door", y: top / 2, height: top, depth: 0.04 });
      } else {
        const { sill, top } = windowSpan(o, H);
        push("sill", o.s0, o.s1, 0, sill);
        push("lintel", o.s0, o.s1, top, H);
        panes.push({ ...pane, kind: "window", y: (sill + top) / 2, height: top - sill, depth: 0.02 });
      }
      cursor = o.s1;
    }
    push("wall", cursor, length + wall.thickness / 2, 0, H);
  }
  return { blocks, panes };
}

export function pointInPolygon(p: Point, polygon: Point[]) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export const roomAt = (plan: Plan, p: Point) => plan.rooms.find((r) => pointInPolygon(p, r.polygon)) ?? null;

function distanceToSegment(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy || 1e-9;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return { distance: Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy), along: t * Math.sqrt(len2) };
}

/** True when a person standing at `p` does not overlap any wall (doorways are passable). */
export function canStand(plan: Plan, p: Point, radius = BODY_RADIUS) {
  for (const wall of plan.walls) {
    const { distance, along } = distanceToSegment(p, wall.a, wall.b);
    if (distance >= wall.thickness / 2 + radius) continue;
    const door = plan.openings.find(
      (o) =>
        o.wallId === wall.id &&
        o.kind === "door" &&
        along > o.offset + 0.05 &&
        along < o.offset + o.width - 0.05,
    );
    if (!door) return false;
  }
  return true;
}

/**
 * Moves from `from` by `delta`, sliding along walls instead of stopping dead.
 * Long steps are split so a fast move cannot tunnel through a thin wall.
 */
export function walk(plan: Plan, from: Point, delta: Point, radius = BODY_RADIUS): Point {
  const steps = Math.max(1, Math.ceil(Math.hypot(delta.x, delta.y) / 0.05));
  let p = from;
  for (let i = 0; i < steps; i++) {
    const dx = delta.x / steps;
    const dy = delta.y / steps;
    const both = { x: p.x + dx, y: p.y + dy };
    if (canStand(plan, both, radius)) p = both;
    else if (canStand(plan, { x: p.x + dx, y: p.y }, radius)) p = { x: p.x + dx, y: p.y };
    else if (canStand(plan, { x: p.x, y: p.y + dy }, radius)) p = { x: p.x, y: p.y + dy };
    else break;
  }
  return p;
}

/** Where the walk starts: the middle of the largest room (or of the drawing). */
export function startPoint(plan: Plan): Point {
  const largest = [...plan.rooms].sort((a, b) => polygonArea(b.polygon) - polygonArea(a.polygon))[0];
  if (largest) {
    const c = centroid(largest.polygon);
    if (pointInPolygon(c, largest.polygon) && canStand(plan, c)) return c;
    // L-shaped room: centroid may fall outside; try the vertices' neighbourhood.
    for (const v of largest.polygon) {
      const q = { x: v.x + (c.x - v.x) * 0.3, y: v.y + (c.y - v.y) * 0.3 };
      if (pointInPolygon(q, largest.polygon) && canStand(plan, q)) return q;
    }
  }
  const b = bounds(plan);
  return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
}

// --- furniture ----------------------------------------------------------------------------

export const furnitureKinds = [
  "bed",
  "nightstand",
  "wardrobe",
  "sofa",
  "coffeeTable",
  "rug",
  "tvUnit",
  "kitchenCounter",
  "diningTable",
  "chair",
  "bathtub",
  "toilet",
  "sink",
  "shoeCabinet",
  "plant",
] as const;
export type FurnitureKind = (typeof furnitureKinds)[number];

export interface FurnitureItem {
  kind: FurnitureKind;
  roomId: string;
  /** Centre on the floor */
  x: number;
  z: number;
  /** Footprint along the anchor wall and away from it */
  width: number;
  depth: number;
  /** Faces away from the anchor wall: model front is +z, rotated around y (three.js) */
  rotationY: number;
}

type Rect = { x0: number; y0: number; x1: number; y1: number };

/** One item relative to a wall of the room's bounding box: offset along it, distance from it. */
interface Slot {
  kind: FurnitureKind;
  width: number;
  depth: number;
  /** -1..1: position along the wall (0 = middle) as a share of free space */
  along?: number;
  /** Extra gap from the wall, m */
  gap?: number;
  /** Place against the opposite wall */
  opposite?: boolean;
  /** Absolute offset along the wall from the middle, m (overrides `along`) */
  shift?: number;
  optional?: boolean;
}

const layouts: Partial<Record<RoomType, Slot[]>> = {
  bedroom: [
    { kind: "bed", width: 1.6, depth: 2.0 },
    { kind: "nightstand", width: 0.45, depth: 0.4, shift: -1.1 },
    { kind: "nightstand", width: 0.45, depth: 0.4, shift: 1.1 },
    { kind: "wardrobe", width: 1.8, depth: 0.6, opposite: true, optional: true },
  ],
  living: [
    { kind: "sofa", width: 2.2, depth: 0.9 },
    { kind: "rug", width: 2.2, depth: 1.5, gap: 0.8 },
    { kind: "coffeeTable", width: 1.1, depth: 0.6, gap: 1.25 },
    { kind: "tvUnit", width: 1.8, depth: 0.42, opposite: true, optional: true },
    { kind: "plant", width: 0.45, depth: 0.45, along: 1, optional: true },
  ],
  kitchen: [
    { kind: "kitchenCounter", width: 2.4, depth: 0.62, along: -1 },
    { kind: "diningTable", width: 1.2, depth: 0.8, opposite: true, gap: 0.55, optional: true },
    { kind: "chair", width: 0.45, depth: 0.45, opposite: true, gap: 0.1, shift: -0.35, optional: true },
    { kind: "chair", width: 0.45, depth: 0.45, opposite: true, gap: 0.1, shift: 0.35, optional: true },
  ],
  bathroom: [
    { kind: "bathtub", width: 1.7, depth: 0.75, along: -1 },
    { kind: "sink", width: 0.6, depth: 0.45, opposite: true, along: -1, optional: true },
    { kind: "toilet", width: 0.4, depth: 0.65, opposite: true, along: 1, optional: true },
  ],
  hallway: [{ kind: "shoeCabinet", width: 1.0, depth: 0.35 }],
  balcony: [
    { kind: "chair", width: 0.5, depth: 0.5, shift: -0.35 },
    { kind: "chair", width: 0.5, depth: 0.5, shift: 0.35, optional: true },
    { kind: "plant", width: 0.4, depth: 0.4, along: 1, optional: true },
  ],
};

/** Furniture that would cover a window */
const tallKinds = new Set<FurnitureKind>(["wardrobe", "kitchenCounter", "shoeCabinet", "tvUnit"]);

const overlaps = (a: Rect, b: Rect) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** Areas kept free: in front of doors (both sides) and of windows (low furniture only is fine, but keep it simple). */
function keepClear(plan: Plan): { rect: Rect; door: boolean }[] {
  const zones: { rect: Rect; door: boolean }[] = [];
  for (const o of plan.openings) {
    const wall = plan.walls.find((w) => w.id === o.wallId);
    if (!wall) continue;
    const len = wallLength(wall) || 1;
    const ux = (wall.b.x - wall.a.x) / len;
    const uy = (wall.b.y - wall.a.y) / len;
    const reach = o.kind === "door" ? o.width + 0.1 : 0.5;
    const pts = [o.offset, o.offset + o.width].flatMap((s) =>
      [-1, 1].map((side) => ({
        x: wall.a.x + ux * s - uy * side * (reach + wall.thickness / 2),
        y: wall.a.y + uy * s + ux * side * (reach + wall.thickness / 2),
      })),
    );
    zones.push({
      door: o.kind === "door",
      rect: {
        x0: Math.min(...pts.map((p) => p.x)),
        y0: Math.min(...pts.map((p) => p.y)),
        x1: Math.max(...pts.map((p) => p.x)),
        y1: Math.max(...pts.map((p) => p.y)),
      },
    });
  }
  return zones;
}

/**
 * Simple automatic furnishing: the room type's set of items is placed against one wall of the
 * room (the one that leaves doors free), the rest against the opposite wall. Items that do not
 * fit are skipped; rooms of type "other" stay empty.
 */
export function furnish(plan: Plan): FurnitureItem[] {
  const zones = keepClear(plan);
  const items: FurnitureItem[] = [];
  for (const room of plan.rooms) {
    const layout = layouts[room.type];
    if (!layout) continue;
    const placed = furnishRoom(room, layout, zones);
    items.push(...placed);
  }
  return items;
}

function furnishRoom(room: Room, layout: Slot[], zones: { rect: Rect; door: boolean }[]): FurnitureItem[] {
  const xs = room.polygon.map((p) => p.x);
  const ys = room.polygon.map((p) => p.y);
  const box: Rect = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  // Walls of the bounding box: north, south, west, east. Try the longer ones first.
  const sides = (["n", "s", "w", "e"] as const)
    .map((side) => ({ side, length: side === "n" || side === "s" ? box.x1 - box.x0 : box.y1 - box.y0 }))
    .sort((a, b) => b.length - a.length);
  let best: FurnitureItem[] = [];
  for (const { side } of sides) {
    const result: FurnitureItem[] = [];
    let ok = true;
    for (const slot of layout) {
      const item = place(room, box, side, slot, zones, result);
      if (item) result.push(item);
      else if (!slot.optional) {
        ok = false;
        break;
      }
    }
    if (ok && result.length > best.length) best = result;
    if (ok && result.length === layout.length) break;
  }
  return best;
}

const opposite = { n: "s", s: "n", w: "e", e: "w" } as const;

function place(
  room: Room,
  box: Rect,
  anchor: "n" | "s" | "w" | "e",
  slot: Slot,
  zones: { rect: Rect; door: boolean }[],
  taken: FurnitureItem[],
): FurnitureItem | null {
  const side = slot.opposite ? opposite[anchor] : anchor;
  const horizontal = side === "n" || side === "s";
  const wallLen = horizontal ? box.x1 - box.x0 : box.y1 - box.y0;
  const free = wallLen - slot.width - 0.1;
  if (free < 0) return null;
  const mid = horizontal ? (box.x0 + box.x1) / 2 : (box.y0 + box.y1) / 2;
  const along = mid + (slot.shift ?? ((slot.along ?? 0) * free) / 2);
  const from = 0.02 + (slot.gap ?? 0) + slot.depth / 2;
  const c =
    side === "n"
      ? { x: along, y: box.y0 + from }
      : side === "s"
        ? { x: along, y: box.y1 - from }
        : side === "w"
          ? { x: box.x0 + from, y: along }
          : { x: box.x1 - from, y: along };
  const hw = (horizontal ? slot.width : slot.depth) / 2;
  const hd = (horizontal ? slot.depth : slot.width) / 2;
  const rect: Rect = { x0: c.x - hw, y0: c.y - hd, x1: c.x + hw, y1: c.y + hd };
  const corners = [
    { x: rect.x0, y: rect.y0 },
    { x: rect.x1, y: rect.y0 },
    { x: rect.x1, y: rect.y1 },
    { x: rect.x0, y: rect.y1 },
  ];
  if (!corners.every((p) => pointInPolygon(p, room.polygon))) return null;
  // Door swings stay free (a rug may lie there); windows only block tall furniture.
  const tall = tallKinds.has(slot.kind);
  if (slot.kind !== "rug" && zones.some((z) => (z.door || tall) && overlaps(z.rect, rect))) return null;
  const solid = taken.filter((t) => t.kind !== "rug");
  if (
    slot.kind !== "rug" &&
    solid.some((t) =>
      overlaps(rect, {
        x0: t.x - (isHorizontal(t) ? t.width : t.depth) / 2,
        y0: t.z - (isHorizontal(t) ? t.depth : t.width) / 2,
        x1: t.x + (isHorizontal(t) ? t.width : t.depth) / 2,
        y1: t.z + (isHorizontal(t) ? t.depth : t.width) / 2,
      }),
    )
  )
    return null;
  // Facing into the room, away from its wall.
  const rotationY = side === "n" ? 0 : side === "s" ? Math.PI : side === "w" ? Math.PI / 2 : -Math.PI / 2;
  return {
    kind: slot.kind,
    roomId: room.id,
    x: c.x,
    z: c.y,
    width: slot.width,
    depth: slot.depth,
    rotationY,
  };
}

const isHorizontal = (item: FurnitureItem) => Math.abs(Math.sin(item.rotationY)) < 0.5;

/**
 * The most open direction from a point (unit vector in plan coordinates): the one with the
 * longest free line of sight, so a walk does not start facing a wall.
 */
export function bestViewDirection(plan: Plan, from: Point, samples = 24): Point {
  let best = { x: 0, y: -1 };
  let longest = -1;
  for (let i = 0; i < samples; i++) {
    const a = (i / samples) * Math.PI * 2;
    const d = { x: Math.cos(a), y: Math.sin(a) };
    let reach = 0;
    while (
      reach < 20 &&
      canStand(plan, { x: from.x + d.x * (reach + 0.1), y: from.y + d.y * (reach + 0.1) }, 0.05)
    ) {
      reach += 0.1;
    }
    if (reach > longest + 1e-6) {
      longest = reach;
      best = d;
    }
  }
  return best;
}
