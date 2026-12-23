import { describe, expect, it } from "vitest";
import { calibrateByTotalArea, calibrateByWallLength, factorFromTotalArea } from "@/lib/floorplan/calibrate";
import {
  areaDiscrepancies,
  centroid,
  clampOpening,
  nearestWall,
  polygonArea,
  roomArea,
  snapPoint,
  totalArea,
} from "@/lib/floorplan/geometry";
import { commit, createHistory, redo, undo } from "@/lib/floorplan/history";
import { emptyPlan, planSchema, type Plan } from "@/lib/floorplan/schema";

const rect = (x: number, y: number, w: number, h: number) => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];

/** Two rooms with areas written on the plan: 4.0 × 3.0 = 12 m² and an L-shape of 14 m². */
function samplePlan(): Plan {
  return {
    ...emptyPlan(),
    walls: [
      { id: "w1", a: { x: 0, y: 0 }, b: { x: 8, y: 0 }, thickness: 0.3, exterior: true },
      { id: "w2", a: { x: 4, y: 0 }, b: { x: 4, y: 3 }, thickness: 0.12, exterior: false },
    ],
    openings: [{ id: "o1", wallId: "w1", kind: "window", offset: 1, width: 1.4 }],
    rooms: [
      { id: "r1", name: "Bedroom", type: "bedroom", polygon: rect(0, 0, 4, 3), labelArea: 12 },
      {
        id: "r2",
        name: "Living",
        type: "living",
        polygon: [
          { x: 4, y: 0 },
          { x: 8, y: 0 },
          { x: 8, y: 5 },
          { x: 6, y: 5 },
          { x: 6, y: 3 },
          { x: 4, y: 3 },
        ],
        labelArea: 14,
      },
    ],
  };
}

describe("floor plan geometry", () => {
  it("computes polygon areas (shoelace), whatever the vertex order", () => {
    expect(polygonArea(rect(0, 0, 4, 3))).toBeCloseTo(12);
    expect(polygonArea(rect(0, 0, 4, 3).reverse())).toBeCloseTo(12);
    expect(roomArea(samplePlan().rooms[1]!)).toBeCloseTo(4 * 3 + 2 * 2);
    expect(
      polygonArea([
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ]),
    ).toBe(0);
  });

  it("finds the centroid of a room for its label", () => {
    expect(centroid(rect(2, 2, 4, 2))).toEqual({ x: 4, y: 3 });
  });

  it("highlights rooms whose drawn area differs from the written one by more than 3%", () => {
    const plan = samplePlan();
    // r2 is drawn as 16 m² but labelled 14 m²: 14% off.
    expect(areaDiscrepancies(plan).map((d) => d.roomId)).toEqual(["r2"]);
    // After the user moves the inner corner (6,5)→(6,4)… the L becomes 4×3 + 2×1 = 14 m².
    const edited: Plan = {
      ...plan,
      rooms: plan.rooms.map((r) =>
        r.id === "r2" ? { ...r, polygon: r.polygon.map((p) => (p.y === 5 ? { ...p, y: 4 } : p)) } : r,
      ),
    };
    expect(areaDiscrepancies(edited)).toEqual([]);
    for (const room of edited.rooms) {
      expect(Math.abs(roomArea(room) - room.labelArea!) / room.labelArea!).toBeLessThanOrEqual(0.03);
    }
  });

  it("calibrates by the unit's total area (areas scale with the square of lengths)", () => {
    const plan = samplePlan();
    expect(totalArea(plan)).toBeCloseTo(28);
    expect(factorFromTotalArea(plan, 112)).toBeCloseTo(2);
    const calibrated = calibrateByTotalArea(plan, 112);
    expect(totalArea(calibrated)).toBeCloseTo(112, 1);
    expect(calibrated.walls[0]!.b.x).toBeCloseTo(16);
    expect(calibrated.walls[0]!.thickness).toBe(0.3); // thickness is a real size, not scaled
    expect(calibrated.openings[0]!.offset).toBeCloseTo(2);
    expect(calibrated.calibration).toEqual({ method: "total_area", reference: 112 });
    expect(planSchema.parse(calibrated)).toBeTruthy();
  });

  it("calibrates by a known wall length", () => {
    const calibrated = calibrateByWallLength(samplePlan(), "w1", 10);
    expect(calibrated.walls[0]!.b.x).toBeCloseTo(10);
    expect(roomArea(calibrated.rooms[0]!)).toBeCloseTo(12 * (10 / 8) ** 2, 2);
    expect(calibrateByWallLength(samplePlan(), "missing", 10)).toEqual(samplePlan());
  });

  it("snaps to vertices first, then to the grid, and keeps lines straight", () => {
    const targets = [{ x: 4, y: 3 }];
    expect(snapPoint({ x: 4.08, y: 2.95 }, { targets })).toEqual({ x: 4, y: 3 });
    expect(snapPoint({ x: 1.234, y: 2.468 }, { grid: 0.1 })).toEqual({ x: 1.2, y: 2.5 });
    // Almost horizontal from (0,0): y is locked to 0.
    expect(snapPoint({ x: 3.02, y: 0.21 }, { grid: 0.05, from: { x: 0, y: 0 } })).toEqual({ x: 3, y: 0 });
    expect(snapPoint({ x: 0.1, y: 2 }, { grid: 0.05, from: { x: 0, y: 0 } })).toEqual({ x: 0, y: 2 });
  });

  it("finds the wall under the cursor and keeps openings inside walls", () => {
    const plan = samplePlan();
    expect(nearestWall(plan, { x: 3.9, y: 1.5 })?.wall.id).toBe("w2");
    expect(nearestWall(plan, { x: 2, y: 2 })).toBeNull();
    const clamped = clampOpening(
      { id: "o", wallId: "w2", kind: "door", offset: 2.8, width: 0.9 },
      plan.walls[1]!,
    );
    expect(clamped.offset).toBeCloseTo(2.1);
  });

  it("undo / redo walk through edits; a new edit drops the redo branch", () => {
    let h = createHistory(1);
    h = commit(h, 2);
    h = commit(h, 3);
    h = undo(h);
    expect(h.present).toBe(2);
    h = redo(h);
    expect(h.present).toBe(3);
    h = undo(undo(h));
    expect(h.present).toBe(1);
    expect(undo(h)).toBe(h);
    h = commit(h, 5);
    expect(h.future).toEqual([]);
    expect(redo(h)).toBe(h);
  });

  it("rejects malformed plans", () => {
    expect(planSchema.safeParse({ ...emptyPlan(), ceilingHeight: 12 }).success).toBe(false);
    expect(
      planSchema.safeParse({ ...emptyPlan(), rooms: [{ id: "r", name: "x", type: "other", polygon: [] }] })
        .success,
    ).toBe(false);
  });
});
