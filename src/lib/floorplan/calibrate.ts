import { polygonArea, round, scalePlan, wallLength } from "./geometry";
import type { Plan } from "./schema";

/**
 * Scale factor that makes the rooms add up to the known total area (m²).
 * Areas scale with the square of lengths, hence the square root.
 */
export function factorFromTotalArea(plan: Plan, totalArea: number) {
  const current = plan.rooms.reduce((s, r) => s + polygonArea(r.polygon), 0);
  if (current <= 0 || totalArea <= 0) return null;
  return Math.sqrt(totalArea / current);
}

/** Scale factor that gives one wall its real length (m). */
export function factorFromWallLength(plan: Plan, wallId: string, length: number) {
  const wall = plan.walls.find((w) => w.id === wallId);
  const current = wall ? wallLength(wall) : 0;
  if (current <= 0 || length <= 0) return null;
  return length / current;
}

export function calibrateByTotalArea(plan: Plan, totalArea: number): Plan {
  const factor = factorFromTotalArea(plan, totalArea);
  if (!factor) return plan;
  return {
    ...scalePlan(plan, factor),
    calibration: { method: "total_area", reference: round(totalArea, 2) },
  };
}

export function calibrateByWallLength(plan: Plan, wallId: string, length: number): Plan {
  const factor = factorFromWallLength(plan, wallId, length);
  if (!factor) return plan;
  return { ...scalePlan(plan, factor), calibration: { method: "wall_length", reference: round(length, 3) } };
}
