/**
 * Compares image-editing models on real room photos. PAID: only runs with --confirm and a budget.
 *
 *   pnpm ai:benchmark --dir ./photos                       # dry run: shows the plan and the cost
 *   pnpm ai:benchmark --dir ./photos --confirm --max-usd 8 # runs (needs FAL_KEY)
 *
 * Options: --models a,b (default: all), --style scandinavian, --stage finished, --furniture
 * Writes .data/benchmark/<time>/index.html: original, each model's result, geometry score, time, cost.
 * Photos are for internal testing only and go nowhere but the model provider.
 */
import "dotenv/config";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import sharp from "sharp";
import { editModels } from "@/config/ai-models";
import { targetStages, type TargetStage } from "@/config/generation";
import { logAiUsage } from "@/server/ai-usage";
import { falImageEdit } from "@/server/ai/fal";
import { geometryMinScore, geometryScore } from "@/server/ai/image-metrics";
import { renovationPrompt } from "@/server/ai/prompts";
import { styleByKey } from "@/server/styles";

const { values } = parseArgs({
  options: {
    dir: { type: "string" },
    models: { type: "string" },
    style: { type: "string", default: "scandinavian" },
    stage: { type: "string", default: "finished" },
    furniture: { type: "boolean", default: false },
    confirm: { type: "boolean", default: false },
    "max-usd": { type: "string" },
  },
});

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

async function main() {
  if (!values.dir) throw new Error("--dir is required");
  const stage = targetStages.find((s) => s === values.stage) as TargetStage | undefined;
  if (!stage) throw new Error(`--stage must be one of ${targetStages.join(", ")}`);
  const wanted = values.models?.split(",");
  const models = wanted ? editModels.filter((m) => wanted.includes(m.id)) : editModels;
  if (models.length === 0) throw new Error("No known models selected");
  const photos = (await readdir(values.dir)).filter((f) => /\.(jpe?g|png|webp)$/i.test(f)).sort();
  if (photos.length === 0) throw new Error("No photos in --dir");

  const estimate =
    photos.length * models.reduce((s, m) => s + m.cost({ variants: 1, hd: false, inputMegapixels: 1.9 }), 0);
  console.log(`${photos.length} photos × ${models.length} models: ${models.map((m) => m.id).join(", ")}`);
  console.log(`Estimated cost: $${estimate.toFixed(2)}`);
  if (!values.confirm) return console.log("Dry run. Add --confirm --max-usd <budget> to run (paid).");
  const budget = Number(values["max-usd"]);
  if (!Number.isFinite(budget) || budget <= 0) throw new Error("--max-usd is required with --confirm");
  if (estimate > budget) throw new Error(`Estimate $${estimate.toFixed(2)} is over the budget $${budget}`);

  const style = await styleByKey(values.style!);
  const prompt = renovationPrompt({ stage, stylePrompt: style?.prompt, furniture: values.furniture! });
  const out = resolve(".data/benchmark", new Date().toISOString().replace(/[:.]/g, "-"));
  await mkdir(out, { recursive: true });
  let spent = 0;
  const rows: string[] = [];

  for (const photo of photos) {
    const image = await readFile(join(values.dir, photo));
    const meta = await sharp(image).rotate().metadata();
    const original = `${rows.length}-original.jpg`;
    await sharp(image)
      .rotate()
      .resize({ width: 1280, withoutEnlargement: true })
      .jpeg()
      .toFile(join(out, original));
    const cells = [`<td><img src="${original}"><br>${escape(photo)}</td>`];
    for (const model of models) {
      if (spent >= budget) {
        cells.push("<td>budget reached</td>");
        continue;
      }
      const started = Date.now();
      try {
        const result = await falImageEdit(model.id).renovate({
          image,
          prompt,
          variants: 1,
          hd: false,
          aspectRatio: (meta.width ?? 4) / (meta.height ?? 3),
        });
        spent += result.costUsd;
        await logAiUsage("benchmark", result, { durationMs: Date.now() - started });
        const file = `${rows.length}-${model.id.replace(/\W+/g, "_")}.jpg`;
        await writeFile(join(out, file), result.images[0]!);
        const score = await geometryScore(image, result.images[0]!);
        const ok = score === null || score >= geometryMinScore();
        const seconds = ((Date.now() - started) / 1000).toFixed(1);
        cells.push(
          `<td><img src="${file}"><br>${ok ? "✓" : "✗"} geometry ${score?.toFixed(2) ?? "n/a"} · ${seconds} s · $${result.costUsd.toFixed(3)}</td>`,
        );
      } catch (error) {
        cells.push(`<td>error: ${escape((error as Error).message)}</td>`);
      }
      console.log(`${photo} · ${model.id} · spent $${spent.toFixed(2)}`);
    }
    rows.push(`<tr>${cells.join("")}</tr>`);
  }

  const head = `<tr><th>Original</th>${models.map((m) => `<th>${escape(m.label)}</th>`).join("")}</tr>`;
  await writeFile(
    join(out, "index.html"),
    `<!doctype html><meta charset="utf-8"><title>Benchmark</title>
<style>body{font:14px system-ui;margin:24px}td,th{vertical-align:top;padding:6px}img{width:360px;display:block}</style>
<h1>Renovation benchmark</h1><p>Prompt: ${escape(prompt)}</p><p>Spent: $${spent.toFixed(2)}</p>
<table>${head}${rows.join("")}</table>`,
  );
  console.log(`Report: ${join(out, "index.html")} · spent $${spent.toFixed(2)}`);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error.message ?? error);
    process.exit(1);
  });
