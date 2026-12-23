import "server-only";
import { round } from "@/lib/floorplan/geometry";
import { roomTypes, type Plan } from "@/lib/floorplan/schema";
import { geminiJson } from "./gemini-client";
import type { FloorplanParser } from "./types";

const xy = {
  type: "OBJECT",
  properties: { x: { type: "NUMBER" }, y: { type: "NUMBER" } },
  required: ["x", "y"],
};

const schema = {
  type: "OBJECT",
  properties: {
    walls: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { a: xy, b: xy, thickness: { type: "NUMBER" }, exterior: { type: "BOOLEAN" } },
        required: ["a", "b", "thickness", "exterior"],
      },
    },
    openings: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          wall: { type: "INTEGER" },
          kind: { type: "STRING", enum: ["door", "window"] },
          a: xy,
          b: xy,
        },
        required: ["wall", "kind", "a", "b"],
      },
    },
    rooms: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING" },
          type: { type: "STRING", enum: [...roomTypes] },
          polygon: { type: "ARRAY", items: xy },
          labelArea: { type: "NUMBER" },
        },
        required: ["name", "type", "polygon"],
      },
    },
    dimension: {
      type: "OBJECT",
      properties: { a: xy, b: xy, metres: { type: "NUMBER" } },
    },
  },
  required: ["walls", "openings", "rooms"],
};

const instruction =
  "This is an apartment floor plan. Return its geometry in PIXEL coordinates of this image (origin top-left). " +
  "walls: wall centre lines with thickness in pixels; exterior=true for the outer walls. " +
  "openings: doors and windows, each on a wall (index into walls) with its two end points. " +
  "rooms: polygon along the inner faces of the walls, the room name as written (keep the language), " +
  "its type, and labelArea = the area in m² written inside the room, if any. " +
  "dimension: one clearly labelled dimension line (end points in pixels and its value in metres), if any.";

type Raw = {
  walls: { a: { x: number; y: number }; b: { x: number; y: number }; thickness: number; exterior: boolean }[];
  openings: {
    wall: number;
    kind: "door" | "window";
    a: { x: number; y: number };
    b: { x: number; y: number };
  }[];
  rooms: {
    name: string;
    type: (typeof roomTypes)[number];
    polygon: { x: number; y: number }[];
    labelArea?: number;
  }[];
  dimension?: { a: { x: number; y: number }; b: { x: number; y: number }; metres: number };
};

/** Paid floor-plan reading with Gemini: also reads room names, written areas and a dimension. */
export const geminiFloorplan: FloorplanParser = {
  name: "gemini",
  paid: true,
  async parse(image) {
    const { data, costUsd, model, width, height } = await geminiJson<Raw>(image, instruction, schema, 1600);
    const dim = data.dimension;
    const dimPx = dim ? Math.hypot(dim.b.x - dim.a.x, dim.b.y - dim.a.y) : 0;
    const thick = data.walls.map((w) => w.thickness).sort((a, b) => a - b);
    const ppm =
      dim && dimPx > 0 && dim.metres > 0
        ? dimPx / dim.metres
        : (thick[Math.floor(thick.length / 2)] ?? 10) / 0.2;
    const pts = [...data.walls.flatMap((w) => [w.a, w.b]), ...data.rooms.flatMap((r) => r.polygon)];
    const originX = Math.min(...pts.map((p) => p.x), width);
    const originY = Math.min(...pts.map((p) => p.y), height);
    const m = (p: { x: number; y: number }) => ({
      x: round((p.x - originX) / ppm),
      y: round((p.y - originY) / ppm),
    });
    const walls = data.walls.map((w, i) => ({
      id: `w${i + 1}`,
      a: m(w.a),
      b: m(w.b),
      thickness: round(Math.min(1, Math.max(0.05, w.thickness / ppm))),
      exterior: w.exterior,
    }));
    const openings = data.openings
      .filter((o) => walls[o.wall])
      .map((o, i) => {
        const wall = walls[o.wall]!;
        const a = m(o.a);
        const b = m(o.b);
        const offset = Math.min(
          Math.hypot(a.x - wall.a.x, a.y - wall.a.y),
          Math.hypot(b.x - wall.a.x, b.y - wall.a.y),
        );
        return {
          id: `o${i + 1}`,
          wallId: wall.id,
          kind: o.kind,
          offset: round(offset),
          width: round(Math.max(0.3, Math.hypot(b.x - a.x, b.y - a.y))),
        };
      });
    const plan: Plan = {
      version: 1,
      ceilingHeight: 2.7,
      walls,
      openings,
      rooms: data.rooms
        .filter((r) => r.polygon.length >= 3)
        .map((r, i) => ({
          id: `r${i + 1}`,
          name: r.name.slice(0, 60),
          type: r.type,
          polygon: r.polygon.map(m),
          ...(r.labelArea && r.labelArea > 0 ? { labelArea: r.labelArea } : {}),
        })),
      source: { width, height, pixelsPerMetre: ppm, originX, originY },
      calibration: dim ? { method: "dimension", reference: dim.metres } : { method: "none" },
    };
    return { plan, provider: "gemini", model, costUsd };
  },
};
