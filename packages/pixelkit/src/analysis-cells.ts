// The analysis image is `factor` × the output size, so output pixel (i, j) owns the square cell of analysis
// pixels x ∈ [i·factor, (i+1)·factor), y likewise. These helpers are shared by every downsampling method.

import type { Raster } from "./raster.ts";

/** An output pixel is visible when at least this share of its cell is covered by the subject. */
export const COVERAGE_VISIBLE = 0.5;

/** What a downsampling method receives: the analysis image and how it maps onto the output grid. */
export interface CellGrid {
  analysis: Raster;
  /** Analysis pixels per output pixel side. */
  factor: number;
  outWidth: number;
  outHeight: number;
}

/** Share of each cell covered by the subject (mean alpha), 0–1, one value per output pixel. */
export function cellCoverage(grid: CellGrid): Float32Array {
  const { analysis, factor, outWidth, outHeight } = grid;
  const coverage = new Float32Array(outWidth * outHeight);
  const d = analysis.data;
  const norm = 1 / (255 * factor * factor);
  for (let j = 0; j < outHeight; j++)
    for (let i = 0; i < outWidth; i++) {
      let sum = 0;
      for (let y = j * factor; y < (j + 1) * factor; y++)
        for (let x = i * factor, p = (y * analysis.width + x) * 4 + 3; x < (i + 1) * factor; x++, p += 4) sum += d[p];
      coverage[j * outWidth + i] = sum * norm;
    }
  return coverage;
}
