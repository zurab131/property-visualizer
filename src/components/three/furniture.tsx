"use client";

import { useMemo } from "react";
import type { FurnitureItem, FurnitureKind } from "@/lib/floorplan/model3d";

/**
 * Low-poly furniture built from boxes and cylinders in code (our own models, no downloads):
 * every piece stands on the floor, its back at -z, facing +z; width along x, depth along z.
 */
type Part = {
  /** box: [w, h, d]; cyl: [radiusTop, radiusBottom, h] */
  shape: "box" | "cyl";
  size: [number, number, number];
  at: [number, number, number];
  color: "wood" | "fabric" | "accent" | "white" | "metal" | "dark" | "green" | "ceramic";
};

const box = (size: Part["size"], at: Part["at"], color: Part["color"]): Part => ({
  shape: "box",
  size,
  at,
  color,
});
const cyl = (size: Part["size"], at: Part["at"], color: Part["color"]): Part => ({
  shape: "cyl",
  size,
  at,
  color,
});

function parts(kind: FurnitureKind, w: number, d: number): Part[] {
  switch (kind) {
    case "bed":
      return [
        box([w, 0.3, d], [0, 0.15, 0], "wood"),
        box([w - 0.06, 0.22, d - 0.1], [0, 0.41, 0.03], "white"),
        box([w, 0.9, 0.08], [0, 0.45, -d / 2 + 0.04], "wood"),
        box([w * 0.4, 0.12, 0.4], [-w * 0.24, 0.58, -d / 2 + 0.35], "white"),
        box([w * 0.4, 0.12, 0.4], [w * 0.24, 0.58, -d / 2 + 0.35], "white"),
        box([w - 0.04, 0.06, d * 0.55], [0, 0.55, d * 0.2], "accent"),
      ];
    case "nightstand":
      return [box([w, 0.5, d], [0, 0.25, 0], "wood"), cyl([0.08, 0.1, 0.3], [0, 0.65, 0], "white")];
    case "wardrobe":
      return [
        box([w, 2.2, d], [0, 1.1, 0], "white"),
        box([0.01, 2.1, 0.01], [0, 1.1, d / 2], "dark"),
        box([0.02, 0.3, 0.03], [-0.06, 1.1, d / 2 + 0.01], "metal"),
        box([0.02, 0.3, 0.03], [0.06, 1.1, d / 2 + 0.01], "metal"),
      ];
    case "sofa":
      return [
        box([w, 0.42, d], [0, 0.21, 0], "fabric"),
        box([w, 0.45, 0.2], [0, 0.62, -d / 2 + 0.1], "fabric"),
        box([0.18, 0.25, d], [-w / 2 + 0.09, 0.54, 0], "fabric"),
        box([0.18, 0.25, d], [w / 2 - 0.09, 0.54, 0], "fabric"),
        box([w / 2 - 0.22, 0.12, d - 0.3], [-(w / 4) + 0.04, 0.48, 0.08], "fabric"),
        box([w / 2 - 0.22, 0.12, d - 0.3], [w / 4 - 0.04, 0.48, 0.08], "fabric"),
        box([0.4, 0.32, 0.12], [-w / 4, 0.7, -d / 2 + 0.26], "accent"),
      ];
    case "coffeeTable":
      return [
        box([w, 0.04, d], [0, 0.4, 0], "wood"),
        ...[-1, 1].flatMap((sx) =>
          [-1, 1].map((sz) =>
            box([0.04, 0.38, 0.04], [sx * (w / 2 - 0.06), 0.19, sz * (d / 2 - 0.06)], "dark"),
          ),
        ),
      ];
    case "rug":
      return [box([w, 0.012, d], [0, 0.006, 0], "accent")];
    case "tvUnit":
      return [
        box([w, 0.45, d], [0, 0.225, 0], "wood"),
        box([1.2, 0.7, 0.04], [0, 1.25, -d / 2 + 0.05], "dark"),
      ];
    case "kitchenCounter":
      return [
        box([w, 0.86, d], [0, 0.43, 0], "white"),
        box([w + 0.02, 0.04, d + 0.02], [0, 0.88, 0], "wood"),
        box([w, 0.7, 0.35], [0, 1.85, -d / 2 + 0.175], "white"),
        box([0.5, 0.02, 0.4], [-w / 4, 0.905, 0], "metal"),
        cyl([0.02, 0.02, 0.3], [-w / 4, 1.05, -d / 2 + 0.08], "metal"),
        box([0.6, 0.01, 0.5], [w / 4, 0.905, 0], "dark"),
      ];
    case "diningTable":
      return [
        box([w, 0.04, d], [0, 0.74, 0], "wood"),
        ...[-1, 1].flatMap((sx) =>
          [-1, 1].map((sz) =>
            box([0.05, 0.72, 0.05], [sx * (w / 2 - 0.07), 0.36, sz * (d / 2 - 0.07)], "wood"),
          ),
        ),
      ];
    case "chair":
      return [
        box([w, 0.04, d], [0, 0.45, 0], "wood"),
        box([w, 0.45, 0.04], [0, 0.69, -d / 2 + 0.02], "wood"),
        ...[-1, 1].flatMap((sx) =>
          [-1, 1].map((sz) =>
            box([0.035, 0.44, 0.035], [sx * (w / 2 - 0.03), 0.22, sz * (d / 2 - 0.03)], "dark"),
          ),
        ),
      ];
    case "bathtub":
      return [
        box([w, 0.55, d], [0, 0.275, 0], "ceramic"),
        box([w - 0.12, 0.02, d - 0.12], [0, 0.545, 0], "white"),
      ];
    case "toilet":
      return [
        box([0.36, 0.4, 0.5], [0, 0.2, 0.05], "ceramic"),
        box([0.38, 0.38, 0.16], [0, 0.6, -d / 2 + 0.08], "ceramic"),
      ];
    case "sink":
      return [
        box([w, 0.5, d], [0, 0.55, 0], "wood"),
        box([w - 0.06, 0.06, d - 0.06], [0, 0.83, 0], "ceramic"),
      ];
    case "shoeCabinet":
      return [
        box([w, 0.9, d], [0, 0.45, 0], "white"),
        box([0.5, 0.7, 0.02], [0, 1.5, -d / 2 + 0.01], "metal"),
      ];
    case "plant":
      return [cyl([0.16, 0.12, 0.35], [0, 0.175, 0], "dark"), cyl([0.01, 0.22, 0.75], [0, 0.72, 0], "green")];
  }
}

export interface FurniturePalette {
  wood: string;
  fabric: string;
  accent: string;
}

const fixed = { white: "#f3f1ec", metal: "#9a9c9e", dark: "#2f2d2a", green: "#5f7a55", ceramic: "#fbfbf9" };

export function Furniture({ items, palette }: { items: FurnitureItem[]; palette: FurniturePalette }) {
  const colors = useMemo(() => ({ ...fixed, ...palette }), [palette]);
  return (
    <group name="furniture">
      {items.map((item, i) => (
        <group key={i} position={[item.x, 0, item.z]} rotation={[0, item.rotationY, 0]} name={item.kind}>
          {parts(item.kind, item.width, item.depth).map((part, j) => (
            <mesh key={j} position={part.at} castShadow receiveShadow>
              {part.shape === "box" ? (
                <boxGeometry args={part.size} />
              ) : (
                <cylinderGeometry args={[part.size[0], part.size[1], part.size[2], 14]} />
              )}
              <meshStandardMaterial
                color={colors[part.color]}
                roughness={part.color === "metal" ? 0.35 : part.color === "ceramic" ? 0.25 : 0.8}
                metalness={part.color === "metal" ? 0.6 : 0}
              />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}
