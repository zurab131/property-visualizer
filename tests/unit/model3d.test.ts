import { describe, expect, it } from "vitest";
import {
  bestViewDirection,
  buildWalls,
  canStand,
  DOOR_HEIGHT,
  furnish,
  pointInPolygon,
  startPoint,
  walk,
  WINDOW_SILL,
} from "@/lib/floorplan/model3d";
import { emptyPlan, type Plan } from "@/lib/floorplan/schema";

const rect = (x: number, y: number, w: number, h: number) => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];

/** Two rooms side by side (4×4 m each), a door between them and a window in the north wall. */
function twoRooms(): Plan {
  return {
    ...emptyPlan(),
    ceilingHeight: 2.7,
    walls: [
      { id: "n", a: { x: 0, y: 0 }, b: { x: 8, y: 0 }, thickness: 0.3, exterior: true },
      { id: "s", a: { x: 0, y: 4 }, b: { x: 8, y: 4 }, thickness: 0.3, exterior: true },
      { id: "w", a: { x: 0, y: 0 }, b: { x: 0, y: 4 }, thickness: 0.3, exterior: true },
      { id: "e", a: { x: 8, y: 0 }, b: { x: 8, y: 4 }, thickness: 0.3, exterior: true },
      { id: "mid", a: { x: 4, y: 0 }, b: { x: 4, y: 4 }, thickness: 0.12, exterior: false },
    ],
    openings: [
      { id: "door", wallId: "mid", kind: "door", offset: 1.5, width: 0.9 },
      { id: "win", wallId: "n", kind: "window", offset: 1, width: 1.4 },
    ],
    rooms: [
      { id: "a", name: "Living", type: "living", polygon: rect(0.15, 0.15, 3.79, 3.7) },
      { id: "b", name: "Bedroom", type: "bedroom", polygon: rect(4.06, 0.15, 3.79, 3.7) },
    ],
  };
}

describe("3D model of a plan", () => {
  it("cuts walls around doors (lintel) and windows (sill + lintel), closing corners", () => {
    const { blocks, panes } = buildWalls(twoRooms());
    const mid = blocks.filter((b) => b.wallId === "mid");
    expect(mid.map((b) => b.kind).sort()).toEqual(["lintel", "wall", "wall"]);
    const lintel = mid.find((b) => b.kind === "lintel")!;
    expect(lintel.y - lintel.height / 2).toBeCloseTo(DOOR_HEIGHT);
    expect(lintel.y + lintel.height / 2).toBeCloseTo(2.7);
    expect(lintel.length).toBeCloseTo(0.9);
    // Solid parts + opening = wall length + thickness (corners overlap by half a thickness).
    const total = mid.filter((b) => b.kind === "wall").reduce((s, b) => s + b.length, 0) + 0.9;
    expect(total).toBeCloseTo(4 + 0.12);

    const north = blocks.filter((b) => b.wallId === "n");
    expect(north.map((b) => b.kind).sort()).toEqual(["lintel", "sill", "wall", "wall"]);
    expect(north.find((b) => b.kind === "sill")!.height).toBeCloseTo(WINDOW_SILL);
    expect(panes.map((p) => p.kind).sort()).toEqual(["door", "window"]);
    // A wall along +z is rotated by -90° around y.
    expect(mid[0]!.rotationY).toBeCloseTo(-Math.PI / 2);
  });

  it("a person cannot walk through walls but can through doors", () => {
    const plan = twoRooms();
    expect(canStand(plan, { x: 2, y: 2 })).toBe(true);
    expect(canStand(plan, { x: 4, y: 0.5 })).toBe(false); // inside the middle wall
    expect(canStand(plan, { x: 4, y: 1.95 })).toBe(true); // in the doorway

    // Walking east from the living room at door height passes into the bedroom…
    const through = walk(plan, { x: 3, y: 1.95 }, { x: 2, y: 0 });
    expect(through.x).toBeCloseTo(5);
    // …but at another height stops before the wall.
    const blocked = walk(plan, { x: 3, y: 3 }, { x: 2, y: 0 });
    expect(blocked.x).toBeLessThan(4 - 0.06 - 0.24);
    // Diagonal into a wall slides along it.
    const slid = walk(plan, { x: 3, y: 3 }, { x: 2, y: 0.5 });
    expect(slid.y).toBeCloseTo(3.5);
  });

  it("starts the walk inside the largest room, also for L-shaped rooms", () => {
    const plan = twoRooms();
    const p = startPoint(plan);
    expect(pointInPolygon(p, plan.rooms[0]!.polygon) || pointInPolygon(p, plan.rooms[1]!.polygon)).toBe(true);
    const l: Plan = {
      ...emptyPlan(),
      rooms: [
        {
          id: "l",
          name: "L",
          type: "living",
          polygon: [
            { x: 0, y: 0 },
            { x: 6, y: 0 },
            { x: 6, y: 1 },
            { x: 1, y: 1 },
            { x: 1, y: 6 },
            { x: 0, y: 6 },
          ],
        },
      ],
    };
    expect(pointInPolygon(startPoint(l), l.rooms[0]!.polygon)).toBe(true);
  });

  it("starts looking the most open way (here: through the door, along the flat)", () => {
    const plan = twoRooms();
    const d = bestViewDirection(plan, { x: 3.5, y: 1.95 });
    expect(d.x).toBeGreaterThan(0.95);
  });

  it("furnishes typed rooms inside their walls and keeps doorways free", () => {
    const plan = twoRooms();
    const items = furnish(plan);
    const kinds = items.map((i) => i.kind);
    expect(kinds).toContain("bed");
    expect(kinds).toContain("sofa");
    for (const item of items) {
      const room = plan.rooms.find((r) => r.id === item.roomId)!;
      expect(pointInPolygon({ x: item.x, y: item.z }, room.polygon)).toBe(true);
    }
    // Nothing (except a rug) stands in the door's swing on either side of the middle wall.
    const doorZone = { x0: 4 - 0.06 - 1.0, x1: 4 + 0.06 + 1.0, z0: 1.5, z1: 2.4 };
    for (const item of items.filter((i) => i.kind !== "rug")) {
      const alongX = Math.abs(Math.sin(item.rotationY)) < 0.5;
      const hx = (alongX ? item.width : item.depth) / 2;
      const hz = (alongX ? item.depth : item.width) / 2;
      const hit =
        item.x - hx < doorZone.x1 &&
        item.x + hx > doorZone.x0 &&
        item.z - hz < doorZone.z1 &&
        item.z + hz > doorZone.z0;
      expect(hit, item.kind).toBe(false);
    }
    // Rooms of type "other" stay empty; tiny rooms get only what fits.
    const other = { ...plan, rooms: plan.rooms.map((r) => ({ ...r, type: "other" as const })) };
    expect(furnish(other)).toEqual([]);
    const tiny = { ...plan, rooms: [{ ...plan.rooms[1]!, polygon: rect(5, 1, 1, 1) }] };
    expect(furnish(tiny).find((i) => i.kind === "bed")).toBeUndefined();
  });
});
