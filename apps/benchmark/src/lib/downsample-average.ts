// Downsampling by averaging each cell.
//  - box, sRGB: the mean of the stored byte values. What most "pixelate" filters do.
//  - box, linear: the mean of the light the pixels emit (gamma-correct). Physically right; edges come out lighter.
//  - DPID (Weber et al. 2016, "Rapid, Detail-Preserving Image Downscaling"): a weighted mean in which a
//    source pixel counts more the further its colour is from a smoothed version of the cell's surroundings,
//    so small bright or dark details are not washed out. `power` is the paper's λ; 0 gives the plain box mean.
// All three mix colours, so the result has many in-between colours until it is mapped to a palette.

import { cellCoverage, COVERAGE_VISIBLE, type CellGrid } from "@techbypixel/pixelkit";
import { createOutput, setPixel } from "./cell-output.ts";
import { linearToSrgbByte } from "@techbypixel/pixelkit";
import { SRGB_TO_LINEAR } from "./srgb-linear-table.ts";
import type { Raster } from "@techbypixel/pixelkit";

const BYTE_AS_IS = Float32Array.from({ length: 256 }, (_, v) => v);

/** Alpha-weighted mean colour per cell, 3 floats per output pixel, in linear light (0–1) or as sRGB bytes. */
function cellMeans(grid: CellGrid, linear: boolean): Float32Array {
  const { analysis, factor, outWidth, outHeight } = grid;
  const table = linear ? SRGB_TO_LINEAR : BYTE_AS_IS;
  const means = new Float32Array(outWidth * outHeight * 3);
  const d = analysis.data;
  for (let j = 0; j < outHeight; j++)
    for (let i = 0; i < outWidth; i++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let y = j * factor; y < (j + 1) * factor; y++)
        for (let x = i * factor, p = (y * analysis.width + x) * 4; x < (i + 1) * factor; x++, p += 4) {
          const w = d[p + 3];
          r += table[d[p]] * w;
          g += table[d[p + 1]] * w;
          b += table[d[p + 2]] * w;
          a += w;
        }
      if (a === 0) continue;
      const o = (j * outWidth + i) * 3;
      means[o] = r / a;
      means[o + 1] = g / a;
      means[o + 2] = b / a;
    }
  return means;
}

export function downsampleBox(grid: CellGrid, linear: boolean): Raster {
  const out = createOutput(grid);
  const coverage = cellCoverage(grid);
  const means = cellMeans(grid, linear);
  for (let c = 0; c < coverage.length; c++) {
    if (coverage[c] < COVERAGE_VISIBLE) continue;
    if (linear) setPixel(out, c, linearToSrgbByte(means[c * 3]), linearToSrgbByte(means[c * 3 + 1]), linearToSrgbByte(means[c * 3 + 2]));
    else setPixel(out, c, Math.round(means[c * 3]), Math.round(means[c * 3 + 1]), Math.round(means[c * 3 + 2]));
  }
  return out;
}

/** 3×3 [1 2 1]⊗[1 2 1] smoothing of the cell means, weighted by coverage so empty cells do not darken edges. */
function smoothGuide(means: Float32Array, coverage: Float32Array, width: number, height: number): Float32Array {
  const guide = new Float32Array(means.length);
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      let r = 0, g = 0, b = 0, total = 0;
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          const ni = i + di, nj = j + dj;
          if (ni < 0 || nj < 0 || ni >= width || nj >= height) continue;
          const c = nj * width + ni;
          const w = (2 - Math.abs(di)) * (2 - Math.abs(dj)) * coverage[c];
          r += means[c * 3] * w;
          g += means[c * 3 + 1] * w;
          b += means[c * 3 + 2] * w;
          total += w;
        }
      if (total === 0) continue;
      const o = (j * width + i) * 3;
      guide[o] = r / total;
      guide[o + 1] = g / total;
      guide[o + 2] = b / total;
    }
  return guide;
}

export function downsampleDpid(grid: CellGrid, power: number): Raster {
  const { analysis, factor, outWidth, outHeight } = grid;
  const out = createOutput(grid);
  const coverage = cellCoverage(grid);
  const guide = smoothGuide(cellMeans(grid, true), coverage, outWidth, outHeight);
  const d = analysis.data;
  const lin = SRGB_TO_LINEAR;
  // Distances are divided by the largest possible one (black to white), as in the paper.
  const norm = 1 / Math.sqrt(3);
  for (let j = 0; j < outHeight; j++)
    for (let i = 0; i < outWidth; i++) {
      const c = j * outWidth + i;
      if (coverage[c] < COVERAGE_VISIBLE) continue;
      const gr = guide[c * 3], gg = guide[c * 3 + 1], gb = guide[c * 3 + 2];
      let r = 0, g = 0, b = 0, total = 0;
      for (let y = j * factor; y < (j + 1) * factor; y++)
        for (let x = i * factor, p = (y * analysis.width + x) * 4; x < (i + 1) * factor; x++, p += 4) {
          if (d[p + 3] === 0) continue;
          const pr = lin[d[p]], pg = lin[d[p + 1]], pb = lin[d[p + 2]];
          const dist = Math.hypot(pr - gr, pg - gg, pb - gb) * norm;
          // The small constant keeps a perfectly flat cell from having zero total weight.
          const w = d[p + 3] * (dist ** power + 1e-6);
          r += pr * w;
          g += pg * w;
          b += pb * w;
          total += w;
        }
      if (total === 0) continue;
      setPixel(out, c, linearToSrgbByte(r / total), linearToSrgbByte(g / total), linearToSrgbByte(b / total));
    }
  return out;
}
