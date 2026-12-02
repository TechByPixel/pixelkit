// Headless benchmark: runs every pipeline preset on the fixed input set with the same library the page
// uses, and writes the results where a person (or an agent) can look at them.
//
//   node scripts/run-benchmark.ts            → benchmark-results/
//
// For each case it writes one contact sheet (source reference, then the pipelines in preset order, numbered
// 1–9, each enlarged by a whole factor), every result at native size, and one results.json with the
// metrics and stage timings. Two passes per case, so the downsampling methods are compared on equal terms:
// "no-cleanup" with cleanup switched off for every pipeline, and "cleanup" with it switched on for every one.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { clonePipeline, PIPELINE_PRESETS, type PipelineConfig } from "../src/lib/pipeline-config.ts";
import type { QualityMetrics, StageTimings } from "../src/lib/pipeline-result.ts";
import type { Raster } from "@techbypixel/pixelkit";
import { runPipeline } from "../src/lib/run-pipeline.ts";
import { frameSubject } from "@techbypixel/pixelkit";
import { colourStats, retention, type Retention } from "./colour-retention.ts";
import { composeSheet, enlarge, shrinkSmooth } from "./contact-sheet-drawing.ts";
import { readPng, writePng } from "./png-files.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const inputsDir = join(root, "public", "inputs");
const outDir = join(root, "benchmark-results");

/** The benchmark matrix: which inputs at which frame heights and colour counts. */
const CASES: { input: string; targetHeight: number; colours: number }[] = [
  { input: "hero-view-1", targetHeight: 96, colours: 32 },
  { input: "hero-view-1", targetHeight: 128, colours: 48 },
  { input: "hero-view-1", targetHeight: 192, colours: 48 },
  { input: "hero-view-3", targetHeight: 128, colours: 48 },
  { input: "hero-right", targetHeight: 128, colours: 48 },
  { input: "hero-back", targetHeight: 128, colours: 48 },
  { input: "axe", targetHeight: 64, colours: 24 },
  { input: "axe", targetHeight: 96, colours: 32 },
  { input: "hero-portrait-crop", targetHeight: 128, colours: 64 },
];
const ANALYSIS_FACTOR = 8;

interface ResultRow {
  case: string;
  pass: string;
  pipeline: string;
  width: number;
  height: number;
  factor: number;
  metrics: QualityMetrics;
  retention: Retention;
  timings: StageTimings;
}

function withCleanup(config: PipelineConfig, enabled: boolean): PipelineConfig {
  const copy = clonePipeline(config);
  copy.cleanup.enabled = enabled;
  return copy;
}

mkdirSync(outDir, { recursive: true });
const rows: ResultRow[] = [];
const passes: { name: string; adjust: (c: PipelineConfig) => PipelineConfig }[] = [
  { name: "no-cleanup", adjust: (c) => withCleanup(c, false) },
  { name: "cleanup", adjust: (c) => withCleanup(c, true) },
];

for (const item of CASES) {
  const source = readPng(join(inputsDir, `${item.input}.png`));
  const framed = frameSubject(source, { targetHeight: item.targetHeight, analysisFactor: ANALYSIS_FACTOR });
  const name = `${item.input}-${item.targetHeight}px-${item.colours}c`;
  const zoom = Math.max(1, Math.round(384 / framed.outHeight));
  const reference = shrinkSmooth(framed.analysis, framed.outWidth * zoom, framed.outHeight * zoom);
  const sourceStats = colourStats(framed.analysis);

  for (const pass of passes) {
    const panels: Raster[] = [reference];
    for (const preset of PIPELINE_PRESETS) {
      const config = pass.adjust(preset);
      const out = runPipeline(framed, { colours: item.colours, presetId: null }, config);
      rows.push({ case: name, pass: pass.name, pipeline: preset.id, width: out.image.width, height: out.image.height, factor: framed.factor, metrics: out.metrics, retention: retention(sourceStats, out.image), timings: out.timings });
      writePng(join(outDir, `${name}.${pass.name}.${preset.id}.png`), out.image);
      panels.push(enlarge(out.image, zoom));
    }
    writePng(join(outDir, `${name}.${pass.name}.sheet.png`), composeSheet(panels)); // 0 = source reference, 1–9 = pipelines in preset order
    console.log(`${name} [${pass.name}] ${framed.outWidth}×${framed.outHeight}, factor ${framed.factor}, zoom ×${zoom}`);
  }
}

writeFileSync(join(outDir, "results.json"), JSON.stringify({ analysisFactor: ANALYSIS_FACTOR, pipelines: PIPELINE_PRESETS.map((p) => ({ id: p.id, name: p.name })), rows }, null, 2));

// Compact tables on the console: one line per case and pass, one column per pipeline in preset order.
function table(title: string, value: (row: ResultRow) => string): void {
  console.log(`\n${title}\n${"case".padEnd(44)}${PIPELINE_PRESETS.map((_, i) => String(i + 1).padStart(6)).join("")}`);
  for (const pass of passes)
    for (const item of CASES) {
      const name = `${item.input}-${item.targetHeight}px-${item.colours}c`;
      const cells = PIPELINE_PRESETS.map((p) => value(rows.find((r) => r.case === name && r.pass === pass.name && r.pipeline === p.id)!).padStart(6));
      console.log(`${(name + " [" + pass.name + "]").padEnd(44)}${cells.join("")}`);
    }
}
table("% of visible pixels in clusters of 1–2 pixels", (r) => r.metrics.tinyClusterPct.toFixed(1));
table("chroma kept (result ÷ source, 1.00 = as colourful as the source)", (r) => r.retention.chromaRatio.toFixed(2));
table("lightness contrast kept (result ÷ source)", (r) => r.retention.contrastRatio.toFixed(2));
table("milliseconds in Node (total per pipeline)", (r) => r.timings.total.toFixed(0));
