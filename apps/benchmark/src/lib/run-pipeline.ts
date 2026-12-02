// One pipeline from framed subject to finished sprite: optional outline expansion, downsampling, palette,
// dithering, cleanup, outline, metrics. No registry and no plug-ins: a function and a switch.
// The palette-vote path, cleanup, outer outline and metrics are the package's own functions, so pipeline 8
// with default settings gives the same pixels as convert().
//
// Two families differ in where the palette comes from:
//  - "palette-vote" builds the palette on the full-size analysis image and lets cells vote for palette colours;
//  - every other method first produces a small full-colour image, then builds the palette from that image
//    and maps each pixel to it.

import {
  cleanupPixels,
  downsamplePaletteVote,
  measureQuality,
  renderIndexed,
  type CellGrid,
  type FramedSubject,
  type IndexedImage,
  type Raster,
} from "@techbypixel/pixelkit";
import { downsampleBox, downsampleDpid } from "./downsample-average.ts";
import { downsampleContrastPick } from "./downsample-contrast-pick.ts";
import { downsampleKCentroid } from "./downsample-k-centroid.ts";
import { downsampleCellMedian, downsampleNearest } from "./downsample-point-and-median.ts";
import { expandOutlines } from "./outline-expansion-prepass.ts";
import { buildPalette, quantizerSpace } from "./palette-builder.ts";
import { mapToPalette } from "./palette-mapping-and-dithering.ts";
import type { DownsampleSettings, PaletteSettings, PipelineConfig } from "./pipeline-config.ts";
import type { QualityMetrics, StageTimings } from "./pipeline-result.ts";
import { applyOutline } from "./sprite-outline.ts";

export interface PipelineOutput {
  /** The finished sprite at native resolution; alpha is 0 or 255. */
  image: Raster;
  indexed: IndexedImage;
  metrics: QualityMetrics;
  timings: StageTimings;
}

/** The small full-colour image of every method except palette-vote. */
function downsampleToColour(grid: CellGrid, settings: DownsampleSettings): Raster {
  switch (settings.method) {
    case "nearest":
      return downsampleNearest(grid);
    case "cell-median":
      return downsampleCellMedian(grid);
    case "box-srgb":
      return downsampleBox(grid, false);
    case "box-linear":
      return downsampleBox(grid, true);
    case "dpid":
      return downsampleDpid(grid, settings.detailPower);
    case "k-centroid":
      return downsampleKCentroid(grid, settings.centroids);
    case "contrast-pick":
      return downsampleContrastPick(grid);
    case "palette-vote":
      throw new Error("palette-vote does not produce a full-colour image");
  }
}

export function runPipeline(framed: FramedSubject, paletteSettings: PaletteSettings, config: PipelineConfig): PipelineOutput {
  const timings: StageTimings = { frame: 0, expand: 0, downsample: 0, palette: 0, cleanup: 0, outline: 0, total: 0 };
  const started = performance.now();
  let mark = started;
  const lap = (stage: Exclude<keyof StageTimings, "total" | "frame">) => {
    const now = performance.now();
    timings[stage] += now - mark;
    mark = now;
  };

  let analysis: Raster = framed.analysis;
  if (config.downsample.outlineExpand > 0) analysis = expandOutlines(analysis, framed.factor, config.downsample.outlineExpand);
  lap("expand");
  const grid: CellGrid = { analysis, factor: framed.factor, outWidth: framed.outWidth, outHeight: framed.outHeight };

  let indexed: IndexedImage;
  if (config.downsample.method === "palette-vote") {
    const palette = buildPalette(analysis, paletteSettings, config.quantizer);
    lap("palette");
    // Error diffusion has no meaning for a vote; only the ordered patterns apply.
    const { mode, strength } = config.dither;
    const dither = mode === "bayer-4" || mode === "bayer-8" ? { mode, strength } : null;
    indexed = downsamplePaletteVote(grid, palette, { colourSpace: quantizerSpace(config.quantizer), detailPower: config.downsample.detailPower, dither });
    lap("downsample");
  } else {
    const low = downsampleToColour(grid, config.downsample);
    lap("downsample");
    const palette = buildPalette(low, paletteSettings, config.quantizer);
    indexed = mapToPalette(low, palette, quantizerSpace(config.quantizer), config.dither);
    lap("palette");
  }

  if (config.cleanup.enabled) indexed = cleanupPixels(indexed, config.cleanup);
  lap("cleanup");
  if (config.outline.mode !== "none") indexed = applyOutline(indexed, config.outline);
  lap("outline");

  const image = renderIndexed(indexed);
  const metrics = measureQuality(image);
  timings.total = performance.now() - started;
  return { image, indexed, metrics, timings };
}
