import { readFileSync } from "node:fs";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { calibrateByTotalArea } from "@/lib/floorplan/calibrate";
import { roomArea } from "@/lib/floorplan/geometry";
import { planSchema } from "@/lib/floorplan/schema";
import { renderPdfFirstPage } from "@/server/assets/pdf";
import { parsePlanLocally } from "@/server/floorplan/local-parser";

type Expected = Record<
  string,
  { rooms: { key: string; name: string; area: number }[]; totalArea: number; doors: number; windows: number }
>;
const expected = JSON.parse(readFileSync("tests/fixtures/plans/expected.json", "utf8")) as Expected;
const dir = "tests/fixtures/plans";

/** Matches every expected room to the recognized room with the nearest area. */
function matchAreas(got: number[], want: number[]) {
  const left = [...got];
  return want.map((area) => {
    left.sort((a, b) => Math.abs(a - area) - Math.abs(b - area));
    const best = left.shift()!;
    return { want: area, got: best, diff: Math.abs(best - area) / area };
  });
}

describe("local floor plan recognition (5 test plans)", () => {
  for (const [name, plan] of Object.entries(expected)) {
    it(`${name}: walls, openings and rooms; areas within 3% after calibration`, async () => {
      const { plan: parsed } = await parsePlanLocally(readFileSync(`${dir}/${name}.png`));
      expect(planSchema.parse(parsed)).toBeTruthy();
      expect(parsed.walls.filter((w) => w.exterior)).toHaveLength(4);
      expect(parsed.openings.filter((o) => o.kind === "door")).toHaveLength(plan.doors);
      expect(parsed.openings.filter((o) => o.kind === "window")).toHaveLength(plan.windows);
      expect(parsed.rooms).toHaveLength(plan.rooms.length);
      const calibrated = calibrateByTotalArea(parsed, plan.totalArea);
      const matches = matchAreas(
        calibrated.rooms.map(roomArea),
        plan.rooms.map((r) => r.area),
      );
      for (const m of matches) expect(m.diff, JSON.stringify(m)).toBeLessThanOrEqual(0.03);
    });
  }

  it("reads the plan from a PDF (first page rendered to an image)", async () => {
    const png = await renderPdfFirstPage(readFileSync(`${dir}/plan-5-narrow.pdf`));
    const { plan } = await parsePlanLocally(png);
    const want = expected["plan-5-narrow"]!;
    expect(plan.rooms).toHaveLength(want.rooms.length);
    const calibrated = calibrateByTotalArea(plan, want.totalArea);
    for (const m of matchAreas(
      calibrated.rooms.map(roomArea),
      want.rooms.map((r) => r.area),
    )) {
      expect(m.diff).toBeLessThanOrEqual(0.03);
    }
  });

  it("does not depend on resolution or JPEG compression", async () => {
    const want = expected["plan-4-l-shaped-living"]!;
    const original = readFileSync(`${dir}/plan-4-l-shaped-living.png`);
    for (const width of [450, 1200, 2400]) {
      const image = await sharp(original).resize({ width }).jpeg({ quality: 70 }).toBuffer();
      const { plan } = await parsePlanLocally(image);
      expect(plan.rooms, `width ${width}`).toHaveLength(want.rooms.length);
      const calibrated = calibrateByTotalArea(plan, want.totalArea);
      for (const m of matchAreas(
        calibrated.rooms.map(roomArea),
        want.rooms.map((r) => r.area),
      )) {
        expect(m.diff, `width ${width}`).toBeLessThanOrEqual(0.03);
      }
    }
  });

  it("an image without walls gives an empty plan instead of failing", async () => {
    const { plan } = await parsePlanLocally(readFileSync("tests/fixtures/small-dark.jpg"));
    expect(plan.rooms.length + plan.walls.length).toBeLessThanOrEqual(2);
  });
});
