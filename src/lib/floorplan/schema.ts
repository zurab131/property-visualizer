import { z } from "zod";

/**
 * A floor plan in metres, y axis pointing down (like the image it came from).
 * Walls are centre lines with a thickness; openings sit on a wall at an offset from its start;
 * rooms are polygons along the inner faces of their walls (net floor area).
 */
const point = z.object({ x: z.number().finite(), y: z.number().finite() });

export const roomTypes = ["living", "bedroom", "kitchen", "bathroom", "hallway", "balcony", "other"] as const;
export const openingKinds = ["door", "window"] as const;

export const planSchema = z.object({
  version: z.literal(1),
  ceilingHeight: z.number().min(2).max(6),
  walls: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        a: point,
        b: point,
        thickness: z.number().min(0.05).max(1),
        exterior: z.boolean().default(false),
      }),
    )
    .max(500),
  openings: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        wallId: z.string().min(1).max(40),
        kind: z.enum(openingKinds),
        offset: z.number().min(0),
        width: z.number().min(0.3).max(6),
        /** Opening height, m (door default 2.1, window 1.4) */
        height: z.number().min(0.3).max(5).optional(),
        /** Window sill height above the floor, m (default 0.9) */
        sill: z.number().min(0).max(3).optional(),
      }),
    )
    .max(300),
  rooms: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        name: z.string().trim().max(60),
        type: z.enum(roomTypes),
        polygon: z.array(point).min(3).max(200),
        /** Area written on the source plan, m² — used to check the drawing */
        labelArea: z.number().positive().max(10_000).optional(),
      }),
    )
    .max(100),
  /** Spots where a photo was taken: clicking one in 3D opens the photo and its renovation */
  cameras: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        assetId: z.string().min(1).max(40),
        x: z.number().finite(),
        y: z.number().finite(),
        /** Viewing direction in degrees, 0 = +x, clockwise on screen */
        angle: z.number().min(-360).max(360).default(0),
      }),
    )
    .max(200)
    .optional(),
  /** How the source image maps to metres: metres = (pixel - origin) / pixelsPerMetre */
  source: z
    .object({
      assetId: z.string().optional(),
      width: z.number().positive(),
      height: z.number().positive(),
      pixelsPerMetre: z.number().positive(),
      originX: z.number(),
      originY: z.number(),
    })
    .optional(),
  calibration: z
    .object({
      method: z.enum(["total_area", "wall_length", "dimension", "none"]),
      reference: z.number().optional(),
    })
    .optional(),
});

export type Plan = z.infer<typeof planSchema>;
export type Point = z.infer<typeof point>;
export type Wall = Plan["walls"][number];
export type Opening = Plan["openings"][number];
export type Room = Plan["rooms"][number];
export type RoomType = (typeof roomTypes)[number];
export type CameraPoint = NonNullable<Plan["cameras"]>[number];
export type OpeningKind = (typeof openingKinds)[number];

export const emptyPlan = (): Plan => ({ version: 1, ceilingHeight: 2.7, walls: [], openings: [], rooms: [] });
