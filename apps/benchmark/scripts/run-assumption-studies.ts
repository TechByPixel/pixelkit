// One-variable studies for the assumptions the PoC is meant to check. Each study takes one pipeline and
// changes a single setting across a few values, on two inputs, so the effect of that setting can be seen
// (one contact sheet per study and input) and read off (studies.json and the console table).
//
//   node scripts/run-assumption-studies.ts   → benchmark-results/studies/
//
// On every sheet, panel 0 is the source reference and panels 1…n are the variants in the order listed here.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { clonePipeline, PIPELINE_PRESETS, QUANTIZERS, type PipelineConfig } from "../src/lib/pipeline-config.ts";
import type { Raster } from "@techbypixel/pixelkit";
import { runPipeline } from "../src/lib/run-pipeline.ts";
import { frameSubject } from "@techbypixel/pixelkit";
import { colourStats, paletteError, retention } from "./colour-retention.ts";
import { composeSheet, enlarge, shrinkSmooth } from "./contact-sheet-drawing.ts";
import { readPng, writePng } from "./png-files.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "benchmark-results", "studies");

const CASES = [
  { input: "hero-view-1", targetHeight: 128, colours: 48 },
  { input: "axe", targetHeight: 64, colours: 24 },
];

interface Variant {
  label: string;
  edit?: (config: PipelineConfig) => void;
  /** Analysis factor for this variant; 8 when not given. */
  factor?: number;
  /** Colour count for this variant; the case's own when not given. */
  colours?: number;
}

interface Study {
  id: string;
  /** Preset the variants start from. */
  base: string;
  /** Applied to every variant before its own edit. */
  setup?: (config: PipelineConfig) => void;
  variants: Variant[];
}

const noCleanup = (c: PipelineConfig) => void (c.cleanup.enabled = false);
const quantizerVariants: Variant[] = QUANTIZERS.map((q) => ({ label: q.id, edit: (c) => void (c.quantizer = q.id) }));

const STUDIES: Study[] = [
  { id: "quantizer-on-palette-vote", base: "palette-vote", variants: quantizerVariants },
  { id: "quantizer-on-k-centroid", base: "k-centroid", variants: quantizerVariants },
  { id: "analysis-factor", base: "palette-vote", variants: [4, 8, 12].map((factor) => ({ label: `K=${factor}`, factor })) },
  { id: "detail-power-on-vote", base: "palette-vote", setup: noCleanup, variants: [0, 0.5, 1, 2].map((v) => ({ label: `lambda=${v}`, edit: (c) => void (c.downsample.detailPower = v) })) },
  {
    id: "srgb-vs-linear-average",
    base: "linear-average",
    setup: noCleanup,
    variants: [
      { label: "box-srgb", edit: (c) => void (c.downsample.method = "box-srgb") },
      { label: "box-linear", edit: (c) => void (c.downsample.method = "box-linear") },
    ],
  },
  {
    id: "cleanup-contrast",
    base: "palette-vote",
    variants: [{ label: "off", edit: noCleanup }, ...[0.05, 0.1, 0.15, 0.25].map((v) => ({ label: `contrast=${v}`, edit: (c: PipelineConfig) => void (c.cleanup.contrast = v) }))],
  },
  {
    id: "outline-mode",
    base: "palette-vote",
    variants: (["none", "outer", "selective"] as const).map((mode) => ({ label: mode, edit: (c) => void (c.outline.mode = mode) })),
  },
  { id: "colour-count", base: "palette-vote", variants: [12, 16, 24, 32, 48, 64].map((colours) => ({ label: `${colours} colours`, colours })) },
  {
    id: "outline-expansion",
    base: "palette-vote",
    variants: [
      ...[0, 0.25, 0.5, 1].map((v) => ({ label: `vote, expand=${v}`, edit: (c: PipelineConfig) => void (c.downsample.outlineExpand = v) })),
      ...[0, 0.5].map((v) => ({
        label: `contrast-pick, expand=${v}`,
        edit: (c: PipelineConfig) => {
          c.downsample.method = "contrast-pick";
          c.downsample.outlineExpand = v;
        },
      })),
    ],
  },
  {
    id: "dither",
    base: "linear-average",
    variants: [
      { label: "average, none" },
      { label: "average, bayer-4", edit: (c) => void (c.dither = { mode: "bayer-4", strength: 1 }) },
      { label: "average, floyd-steinberg", edit: (c) => void (c.dither = { mode: "floyd-steinberg", strength: 1 }) },
      {
        label: "vote, bayer-4",
        edit: (c) => {
          c.downsample.method = "palette-vote";
          c.dither = { mode: "bayer-4", strength: 1 };
        },
      },
    ],
  },
];

mkdirSync(outDir, { recursive: true });
const rows: Record<string, unknown>[] = [];
const fixed = (v: number, digits: number) => v.toFixed(digits);

for (const item of CASES) {
  const source = readPng(join(root, "public", "inputs", `${item.input}.png`));
  const name = `${item.input}-${item.targetHeight}px`;
  for (const study of STUDIES) {
    const base = PIPELINE_PRESETS.find((p) => p.id === study.base)!;
    const panels: Raster[] = [];
    console.log(`\n${name} · ${study.id}`);
    console.log(`  ${"variant".padEnd(30)}colours  tiny%  chroma  contrast  palette-error     ms`);
    study.variants.forEach((variant, index) => {
      const framed = frameSubject(source, { targetHeight: item.targetHeight, analysisFactor: variant.factor ?? 8 });
      const zoom = Math.max(1, Math.round(384 / framed.outHeight));
      if (index === 0) panels.push(shrinkSmooth(framed.analysis, framed.outWidth * zoom, framed.outHeight * zoom));
      const config = clonePipeline(base);
      study.setup?.(config);
      variant.edit?.(config);
      const out = runPipeline(framed, { colours: variant.colours ?? item.colours, presetId: null }, config);
      const kept = retention(colourStats(framed.analysis), out.image);
      const error = paletteError(framed.analysis, out.indexed.palette);
      rows.push({ case: name, study: study.id, panel: index + 1, variant: variant.label, factor: framed.factor, metrics: out.metrics, retention: kept, paletteError: error, timings: out.timings });
      panels.push(enlarge(out.image, zoom));
      console.log(
        `  ${`${index + 1} ${variant.label}`.padEnd(30)}${String(out.metrics.colours).padStart(7)}${fixed(out.metrics.tinyClusterPct, 1).padStart(7)}${fixed(kept.chromaRatio, 2).padStart(8)}${fixed(kept.contrastRatio, 2).padStart(10)}${fixed(error, 4).padStart(15)}${fixed(out.timings.total, 0).padStart(7)}`,
      );
    });
    writePng(join(outDir, `${name}.${study.id}.sheet.png`), composeSheet(panels));
  }
}
writeFileSync(join(outDir, "studies.json"), JSON.stringify({ studies: STUDIES.map((s) => ({ id: s.id, base: s.base, variants: s.variants.map((v) => v.label) })), rows }, null, 2));
