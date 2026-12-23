import type { TargetStage } from "./generation";

/** Floor surface drawn as a procedural texture (no image downloads). */
export type FloorPattern = "screed" | "concrete" | "wood" | "stone" | "tile";

export interface FinishLook {
  wall: string;
  ceiling: string;
  floor: string;
  pattern: FloorPattern;
  /** Wet rooms (bathroom) and the kitchen get tiles in a finished flat */
  wetFloor: string;
  accent: string;
  /** Furniture only makes sense in a finished flat */
  furniture: boolean;
}

/** Styles with stone / porcelain floors; the rest get wood. */
const stoneFloors = new Set(["modern", "minimal", "neoclassic", "mediterranean"]);

/**
 * Materials of the 3D model for a finish stage, the same presets as the photo renovation.
 * A style's swatches are [walls, floor, accent].
 */
export function finishLook(stage: TargetStage, style?: { key: string; swatches: string[] }): FinishLook {
  if (stage === "white_box") {
    return {
      wall: "#eeebe4",
      ceiling: "#f1efea",
      floor: "#a9a49b",
      pattern: "screed",
      wetFloor: "#a9a49b",
      accent: "#8a857b",
      furniture: false,
    };
  }
  if (stage === "pre_finish") {
    return {
      wall: "#f6f4ef",
      ceiling: "#f8f7f3",
      floor: "#c9c4ba",
      pattern: "concrete",
      wetFloor: "#c9c4ba",
      accent: "#8a857b",
      furniture: false,
    };
  }
  const [wall = "#efe9df", floor = "#c9a97c", accent = "#7d8b74"] = style?.swatches ?? [];
  return {
    wall,
    ceiling: "#f7f6f2",
    floor,
    pattern: style && stoneFloors.has(style.key) ? "stone" : "wood",
    wetFloor: "#dcdad5",
    accent,
    furniture: true,
  };
}
