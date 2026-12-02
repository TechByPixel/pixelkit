// Contrast-based downsampling: each cell takes one extreme of its own lightness range when its pixels lean
// clearly to one side, and the centre sample otherwise. A mostly dark cell with a few bright pixels becomes
// its darkest value, a mostly bright cell with a few dark pixels its brightest, so cells do not settle on
// muddy in-between tones. The two colour channels take their medians.
//
// "Leans clearly" means: the median sits at least LEAN times closer to one end of the range than to the
// other, and on that same side of the mean. A balanced cell (an even gradient, an edge through the middle)
// therefore keeps its centre sample.
//
// Written from the published description of PixelOE's contrast-aware downsampling (KohakuBlueleaf, 2024);
// this is an independent implementation of the idea, not a port of that code. It is meant to run after the
// outline expansion pre-pass, which is what keeps thin features alive.

import { cellCoverage, COVERAGE_VISIBLE, type CellGrid } from "@techbypixel/pixelkit";
import { createOutput, setPixel } from "./cell-output.ts";
import { oklabToSrgb, srgbToOklab } from "@techbypixel/pixelkit";
import type { Raster } from "@techbypixel/pixelkit";

/** How many times closer to one end of the lightness range the median must be for the cell to lean that way. */
const LEAN = 2;

/** Median of the first n values of a buffer (sorts that part in place); the mean of the two middle values when n is even. */
function median(values: Float32Array, n: number): number {
  const sorted = values.subarray(0, n).sort();
  return n % 2 ? sorted[n >> 1] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
}

export function downsampleContrastPick(grid: CellGrid): Raster {
  const { analysis, factor, outWidth, outHeight } = grid;
  const out = createOutput(grid);
  const coverage = cellCoverage(grid);
  const cell = factor * factor;
  const Ls = new Float32Array(cell), as = new Float32Array(cell), bs = new Float32Array(cell);
  const lab = [0, 0, 0];
  const rgb = [0, 0, 0];
  const d = analysis.data;
  const half = Math.floor(factor / 2);

  for (let cj = 0; cj < outHeight; cj++)
    for (let ci = 0; ci < outWidth; ci++) {
      const c = cj * outWidth + ci;
      if (coverage[c] < COVERAGE_VISIBLE) continue;
      let n = 0;
      let min = Infinity, max = -Infinity, sum = 0;
      for (let y = cj * factor; y < (cj + 1) * factor; y++)
        for (let x = ci * factor, p = (y * analysis.width + x) * 4; x < (ci + 1) * factor; x++, p += 4) {
          if (d[p + 3] === 0) continue;
          srgbToOklab(d[p], d[p + 1], d[p + 2], lab, 0);
          Ls[n] = lab[0];
          as[n] = lab[1];
          bs[n] = lab[2];
          if (lab[0] < min) min = lab[0];
          if (lab[0] > max) max = lab[0];
          sum += lab[0];
          n++;
        }
      if (n === 0) continue;
      const mean = sum / n;

      // Lightness of the centre sample; when that sample is invisible, the cell's median stands in.
      const centre = ((cj * factor + half) * analysis.width + ci * factor + half) * 4;
      let L: number;
      if (d[centre + 3] > 0) {
        srgbToOklab(d[centre], d[centre + 1], d[centre + 2], lab, 0);
        L = lab[0];
      } else L = Number.NaN;

      const a = median(as, n);
      const b = median(bs, n);
      const med = median(Ls, n);
      if (Number.isNaN(L)) L = med;
      const below = med - min;
      const above = max - med;
      if (med < mean && above > below * LEAN) L = min; // dark majority, bright stragglers
      else if (med > mean && below > above * LEAN) L = max; // bright majority, dark stragglers

      oklabToSrgb(L, a, b, rgb, 0);
      setPixel(out, c, rgb[0], rgb[1], rgb[2]);
    }
  return out;
}
