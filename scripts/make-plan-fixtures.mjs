/**
 * Generates the synthetic floor plans used by the recognition tests (tests/fixtures/plans).
 * Each plan is a grid of cells assigned to rooms; walls are drawn on cell edges between
 * different rooms (exterior walls on the outline), with door and window gaps, door arcs,
 * thin window lines, room labels and dimension lines — like a typical developer's plan.
 * Expected net room areas are computed analytically (not from the image) and saved as JSON.
 *
 *   node scripts/make-plan-fixtures.mjs
 */
import { mkdir, writeFile } from "node:fs/promises";
import sharp from "sharp";

const OUT = "tests/fixtures/plans";
const PX = 60; // pixels per metre
const MARGIN = 1.2; // metres around the plan
const EXT = 0.3; // exterior wall thickness, m
const INT = 0.12; // interior wall thickness, m

/** grid: rows of room keys; doors/windows: edges given as [row, col, side] (side: n|s|w|e). */
const plans = [
  {
    name: "plan-1-studio",
    xs: [0, 5.4, 7.4],
    ys: [0, 4.6],
    grid: [["living", "bath"]],
    names: { living: "Living room", bath: "Bathroom" },
    doors: [[0, 0, "e"]],
    windows: [
      [0, 0, "n"],
      [0, 0, "s"],
    ],
  },
  {
    name: "plan-2-one-bedroom",
    xs: [0, 4.2, 7.6],
    ys: [0, 3.4, 6.8],
    grid: [
      ["bed", "bath"],
      ["living", "living"],
    ],
    names: { bed: "Bedroom", bath: "Bathroom", living: "Kitchen-living" },
    doors: [
      [0, 0, "s"],
      [0, 1, "s"],
    ],
    windows: [
      [0, 0, "n"],
      [1, 0, "s"],
      [1, 1, "e"],
    ],
  },
  {
    name: "plan-3-two-bedroom",
    xs: [0, 3.6, 5.8, 9.4],
    ys: [0, 3.8, 7.0],
    grid: [
      ["bed1", "bath", "bed2"],
      ["living", "hall", "kitchen"],
    ],
    names: {
      bed1: "Bedroom",
      bath: "Bathroom",
      bed2: "Bedroom 2",
      living: "Living room",
      hall: "Hall",
      kitchen: "Kitchen",
    },
    doors: [
      [1, 1, "n"],
      [1, 1, "w"],
      [1, 1, "e"],
      [0, 0, "s"],
      [0, 2, "s"],
    ],
    windows: [
      [0, 0, "n"],
      [0, 2, "n"],
      [1, 0, "s"],
      [1, 2, "s"],
    ],
  },
  {
    name: "plan-4-l-shaped-living",
    xs: [0, 3.4, 6.6, 9.0],
    ys: [0, 3.6, 5.8, 8.8],
    grid: [
      ["bed1", "bed2", "bath"],
      ["living", "hall", "kitchen"],
      ["living", "living", "balcony"],
    ],
    names: {
      bed1: "Bedroom",
      bed2: "Bedroom 2",
      bath: "Bathroom",
      living: "Living room",
      hall: "Hall",
      kitchen: "Kitchen",
      balcony: "Balcony",
    },
    doors: [
      [1, 1, "n"],
      [1, 1, "s"],
      [1, 1, "e"],
      [1, 2, "n"],
      [0, 0, "s"],
      [2, 2, "w"],
    ],
    windows: [
      [0, 0, "n"],
      [0, 1, "n"],
      [2, 0, "s"],
      [2, 2, "s"],
      [1, 2, "e"],
    ],
  },
  {
    name: "plan-5-narrow",
    xs: [0, 3.15, 8.05],
    ys: [0, 3.25, 6.45],
    grid: [
      ["kitchen", "living"],
      ["bath", "bed"],
    ],
    names: { kitchen: "Kitchen", living: "Living room", bath: "Bathroom", bed: "Bedroom" },
    doors: [
      [0, 0, "e"],
      [0, 0, "s"],
      [0, 1, "s"],
    ],
    windows: [
      [0, 0, "n"],
      [0, 1, "n"],
      [1, 1, "s"],
    ],
    pdf: true,
  },
];

const neighbour = { n: [-1, 0], s: [1, 0], w: [0, -1], e: [0, 1] };

function render(plan) {
  const { xs, ys, grid } = plan;
  const rows = grid.length;
  const cols = grid[0].length;
  const W = xs.at(-1) + 2 * MARGIN;
  const H = ys.at(-1) + 2 * MARGIN;
  const p = (m) => ((m + MARGIN) * PX).toFixed(1);
  const room = (r, c) => (r >= 0 && c >= 0 && r < rows && c < cols ? grid[r][c] : null);
  const edgeKey = (r, c, side) => `${r},${c},${side}`;
  const has = (list, r, c, side) => list.some(([a, b, s]) => a === r && b === c && s === side);
  const parts = [];
  const gaps = [];
  const thin = [];

  // Cell edges → wall rectangles (centered on the edge, extended to close corners).
  const seen = new Set();
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      for (const side of ["n", "s", "w", "e"]) {
        const [dr, dc] = neighbour[side];
        const other = room(r + dr, c + dc);
        if (other === grid[r][c]) continue;
        const exterior = other === null;
        const key = exterior
          ? edgeKey(r, c, side)
          : [
              edgeKey(r, c, side),
              edgeKey(r + dr, c + dc, { n: "s", s: "n", w: "e", e: "w" }[side]),
            ].sort()[0];
        if (seen.has(key)) continue;
        seen.add(key);
        const t = exterior ? EXT : INT;
        const horizontal = side === "n" || side === "s";
        const at = horizontal ? (side === "n" ? ys[r] : ys[r + 1]) : side === "w" ? xs[c] : xs[c + 1];
        const from = horizontal ? xs[c] : ys[r];
        const to = horizontal ? xs[c + 1] : ys[r + 1];
        const x0 = horizontal ? from - t / 2 : at - t / 2;
        const y0 = horizontal ? at - t / 2 : from - t / 2;
        const w = horizontal ? to - from + t : t;
        const h = horizontal ? t : to - from + t;
        parts.push(
          `<rect x="${p(x0)}" y="${p(y0)}" width="${(w * PX).toFixed(1)}" height="${(h * PX).toFixed(1)}" fill="#111"/>`,
        );

        const isDoor =
          has(plan.doors, r, c, side) ||
          (!exterior && has(plan.doors, r + dr, c + dc, { n: "s", s: "n", w: "e", e: "w" }[side]));
        const isWindow = exterior && has(plan.windows, r, c, side);
        if (isDoor || isWindow) {
          const width = isDoor ? 0.9 : 1.4;
          const mid = (from + to) / 2;
          const a = mid - width / 2;
          const gx = horizontal ? a : at - t / 2 - 0.02;
          const gy = horizontal ? at - t / 2 - 0.02 : a;
          const gw = horizontal ? width : t + 0.04;
          const gh = horizontal ? t + 0.04 : width;
          gaps.push(
            `<rect x="${p(gx)}" y="${p(gy)}" width="${(gw * PX).toFixed(1)}" height="${(gh * PX).toFixed(1)}" fill="#fff"/>`,
          );
          if (isWindow) {
            for (const k of [-t / 2, 0, t / 2]) {
              thin.push(
                horizontal
                  ? `<line x1="${p(a)}" y1="${p(at + k)}" x2="${p(a + width)}" y2="${p(at + k)}" stroke="#333" stroke-width="1.2"/>`
                  : `<line x1="${p(at + k)}" y1="${p(a)}" x2="${p(at + k)}" y2="${p(a + width)}" stroke="#333" stroke-width="1.2"/>`,
              );
            }
          } else {
            // Door leaf and swing arc, drawn into the cell (r, c).
            const sign = side === "n" || side === "w" ? 1 : -1;
            const hx = horizontal ? a : at;
            const hy = horizontal ? at : a;
            const lx = horizontal ? hx : hx + sign * width;
            const ly = horizontal ? hy + sign * width : hy;
            const ex = horizontal ? a + width : at;
            const ey = horizontal ? at : a + width;
            thin.push(
              `<line x1="${p(hx)}" y1="${p(hy)}" x2="${p(lx)}" y2="${p(ly)}" stroke="#333" stroke-width="1.5"/>`,
            );
            thin.push(
              `<path d="M ${p(lx)} ${p(ly)} A ${width * PX} ${width * PX} 0 0 ${sign > 0 === horizontal ? 0 : 1} ${p(ex)} ${p(ey)}" fill="none" stroke="#666" stroke-width="1"/>`,
            );
          }
        }
      }
    }
  }

  // Expected net areas: each cell shrunk by half a wall on every side that has one.
  const areas = {};
  const centers = {};
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const key = grid[r][c];
      const shrink = (side) => {
        const [dr, dc] = neighbour[side];
        const other = room(r + dr, c + dc);
        return other === key ? 0 : other === null ? EXT / 2 : INT / 2;
      };
      const w = xs[c + 1] - xs[c] - shrink("w") - shrink("e");
      const h = ys[r + 1] - ys[r] - shrink("n") - shrink("s");
      areas[key] = (areas[key] ?? 0) + w * h;
      centers[key] ??= [(xs[c] + xs[c + 1]) / 2, (ys[r] + ys[r + 1]) / 2];
    }
  }

  const labels = Object.entries(centers).map(
    ([key, [cx, cy]]) =>
      `<text x="${p(cx)}" y="${p(cy - 0.1)}" font-family="sans-serif" font-size="13" fill="#222" text-anchor="middle">${plan.names[key]}</text>` +
      `<text x="${p(cx)}" y="${p(cy + 0.25)}" font-family="sans-serif" font-size="12" fill="#444" text-anchor="middle">${areas[key].toFixed(1)} m²</text>`,
  );
  const dimY = -0.7;
  const dims = [
    `<line x1="${p(0)}" y1="${p(dimY)}" x2="${p(xs.at(-1))}" y2="${p(dimY)}" stroke="#555" stroke-width="1"/>`,
    `<text x="${p(xs.at(-1) / 2)}" y="${p(dimY - 0.12)}" font-family="sans-serif" font-size="12" fill="#444" text-anchor="middle">${Math.round(xs.at(-1) * 1000)}</text>`,
  ];

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(W * PX)}" height="${Math.round(H * PX)}">
    <rect width="100%" height="100%" fill="#fff"/>${parts.join("")}${gaps.join("")}${thin.join("")}${labels.join("")}${dims.join("")}</svg>`;
  return {
    svg,
    expected: {
      pixelsPerMetre: PX,
      rooms: Object.keys(areas).map((key) => ({
        key,
        name: plan.names[key],
        area: Number(areas[key].toFixed(3)),
      })),
      totalArea: Number(
        Object.values(areas)
          .reduce((s, a) => s + a, 0)
          .toFixed(3),
      ),
      doors: plan.doors.length,
      windows: plan.windows.length,
    },
  };
}

/** Minimal one-page PDF with the plan embedded as a JPEG (what developers often send). */
function pdfWithJpeg(jpeg, width, height) {
  const pageW = (width * 72) / 150;
  const pageH = (height * 72) / 150;
  const content = `q ${pageW.toFixed(2)} 0 0 ${pageH.toFixed(2)} 0 0 cm /Im0 Do Q`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`,
    null,
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  const chunks = [Buffer.from("%PDF-1.4\n")];
  const offsets = [];
  let length = chunks[0].length;
  objects.forEach((body, i) => {
    offsets.push(length);
    const head = Buffer.from(`${i + 1} 0 obj\n`);
    const payload =
      body === null
        ? Buffer.concat([
            Buffer.from(
              `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
            ),
            jpeg,
            Buffer.from("\nendstream"),
          ])
        : Buffer.from(body);
    const tail = Buffer.from("\nendobj\n");
    chunks.push(head, payload, tail);
    length += head.length + payload.length + tail.length;
  });
  const xref = [
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`,
    ...offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`),
  ].join("");
  chunks.push(
    Buffer.from(
      `${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`,
    ),
  );
  return Buffer.concat(chunks);
}

await mkdir(OUT, { recursive: true });
const expected = {};
for (const plan of plans) {
  const { svg, expected: info } = render(plan);
  const png = await sharp(Buffer.from(svg)).png().toBuffer();
  await writeFile(`${OUT}/${plan.name}.png`, png);
  expected[plan.name] = info;
  if (plan.pdf) {
    const { data, info: meta } = await sharp(png)
      .flatten({ background: "#fff" })
      .jpeg({ quality: 92 })
      .toBuffer({ resolveWithObject: true });
    await writeFile(`${OUT}/${plan.name}.pdf`, pdfWithJpeg(data, meta.width, meta.height));
  }
}
await writeFile(`${OUT}/expected.json`, JSON.stringify(expected, null, 2) + "\n");
console.log(`Wrote ${plans.length} plans to ${OUT}`);
