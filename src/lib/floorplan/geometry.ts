import type { Opening, Plan, Point, Room, Wall } from "./schema";

/** Shoelace formula: area of a simple polygon (m²), whatever the vertex order. */
export function polygonArea(points: Point[]) {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

export function centroid(points: Point[]): Point {
  let area = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    const cross = a.x * b.y - b.x * a.y;
    area += cross;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
  }
  if (Math.abs(area) < 1e-9) {
    const n = points.length || 1;
    return { x: points.reduce((s, p) => s + p.x, 0) / n, y: points.reduce((s, p) => s + p.y, 0) / n };
  }
  return { x: cx / (3 * area), y: cy / (3 * area) };
}

export const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
export const wallLength = (wall: Wall) => distance(wall.a, wall.b);

/** Where along the wall (0..length, m) a point projects, and how far it is from the centre line. */
export function projectOnWall(wall: Wall, p: Point) {
  const length = wallLength(wall) || 1e-9;
  const ux = (wall.b.x - wall.a.x) / length;
  const uy = (wall.b.y - wall.a.y) / length;
  const along = (p.x - wall.a.x) * ux + (p.y - wall.a.y) * uy;
  const across = Math.abs(-(p.x - wall.a.x) * uy + (p.y - wall.a.y) * ux);
  return { along: Math.max(0, Math.min(length, along)), across, inside: along >= 0 && along <= length };
}

export function pointOnWall(wall: Wall, along: number): Point {
  const length = wallLength(wall) || 1e-9;
  const t = along / length;
  return { x: wall.a.x + (wall.b.x - wall.a.x) * t, y: wall.a.y + (wall.b.y - wall.a.y) * t };
}

/** The wall nearest to a point, if within `max` metres of its centre line. */
export function nearestWall(plan: Plan, p: Point, max = 0.4) {
  let best: { wall: Wall; along: number; across: number } | null = null;
  for (const wall of plan.walls) {
    const { along, across, inside } = projectOnWall(wall, p);
    if (!inside || across > max) continue;
    if (!best || across < best.across) best = { wall, along, across };
  }
  return best;
}

/** Keeps an opening inside its wall. */
export function clampOpening(opening: Opening, wall: Wall): Opening {
  const length = wallLength(wall);
  const width = Math.min(opening.width, Math.max(0.3, length));
  return { ...opening, width, offset: Math.max(0, Math.min(length - width, opening.offset)) };
}

export const roomArea = (room: Room) => polygonArea(room.polygon);

/** Rooms whose drawn area differs from the area written on the plan by more than `tolerance`. */
export function areaDiscrepancies(plan: Plan, tolerance = 0.03) {
  return plan.rooms
    .filter((room) => room.labelArea)
    .map((room) => {
      const area = roomArea(room);
      const diff = (area - room.labelArea!) / room.labelArea!;
      return { roomId: room.id, area, labelArea: room.labelArea!, diff };
    })
    .filter((d) => Math.abs(d.diff) > tolerance);
}

export const totalArea = (plan: Plan) => plan.rooms.reduce((s, room) => s + roomArea(room), 0);

/** Every vertex the cursor can snap to: wall ends and room corners. */
export function snapTargets(plan: Plan): Point[] {
  return [...plan.walls.flatMap((w) => [w.a, w.b]), ...plan.rooms.flatMap((r) => r.polygon)];
}

/**
 * Snaps a point: first to a nearby existing vertex, else to the grid.
 * `from` locks the segment to horizontal/vertical when it is close to that direction.
 */
export function snapPoint(
  p: Point,
  {
    targets = [],
    grid = 0.05,
    radius = 0.15,
    from,
    orthogonal = true,
  }: { targets?: Point[]; grid?: number; radius?: number; from?: Point; orthogonal?: boolean } = {},
): Point {
  let best: Point | null = null;
  let bestDistance = radius;
  for (const t of targets) {
    const d = distance(p, t);
    if (d <= bestDistance) {
      best = t;
      bestDistance = d;
    }
  }
  if (best) return { ...best };
  let q = grid > 0 ? { x: Math.round(p.x / grid) * grid, y: Math.round(p.y / grid) * grid } : { ...p };
  if (from && orthogonal) {
    const dx = Math.abs(q.x - from.x);
    const dy = Math.abs(q.y - from.y);
    if (dy < dx * 0.25) q = { x: q.x, y: from.y };
    else if (dx < dy * 0.25) q = { x: from.x, y: q.y };
  }
  return { x: round(q.x), y: round(q.y) };
}

export const round = (v: number, digits = 3) => Math.round(v * 10 ** digits) / 10 ** digits;

/** Scales everything (walls, openings, rooms, thicknesses stay) around the origin. */
export function scalePlan(plan: Plan, factor: number): Plan {
  const s = (p: Point) => ({ x: round(p.x * factor), y: round(p.y * factor) });
  return {
    ...plan,
    walls: plan.walls.map((w) => ({ ...w, a: s(w.a), b: s(w.b) })),
    openings: plan.openings.map((o) => ({ ...o, offset: round(o.offset * factor) })),
    rooms: plan.rooms.map((r) => ({ ...r, polygon: r.polygon.map(s) })),
    source: plan.source ? { ...plan.source, pixelsPerMetre: plan.source.pixelsPerMetre / factor } : undefined,
  };
}

/** Bounding box of everything drawn. */
export function bounds(plan: Plan) {
  const pts = [...plan.walls.flatMap((w) => [w.a, w.b]), ...plan.rooms.flatMap((r) => r.polygon)];
  if (pts.length === 0) return { minX: 0, minY: 0, maxX: 10, maxY: 8 };
  return {
    minX: Math.min(...pts.map((p) => p.x)),
    minY: Math.min(...pts.map((p) => p.y)),
    maxX: Math.max(...pts.map((p) => p.x)),
    maxY: Math.max(...pts.map((p) => p.y)),
  };
}
