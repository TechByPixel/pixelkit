// The two simplest downsampling methods.
//  - nearest: one sample from the middle of each cell. No colour is mixed, but which detail survives is luck.
//  - cell median: the per-channel median of the cell's visible pixels, as pixel-tools does today
//    (src/lib/pixel/pixel-grid-cells.ts). Sharper than a mean, but each channel is decided separately,
//    so the result can be a colour no source pixel had.

import type { CellGrid } from "@techbypixel/pixelkit";
import { createOutput, setPixel } from "./cell-output.ts";
import { VISIBLE_ALPHA, type Raster } from "@techbypixel/pixelkit";

export function downsampleNearest(grid: CellGrid): Raster {
  const { analysis, factor, outWidth, outHeight } = grid;
  const out = createOutput(grid);
  const half = Math.floor(factor / 2);
  for (let j = 0; j < outHeight; j++)
    for (let i = 0; i < outWidth; i++) {
      const p = ((j * factor + half) * analysis.width + i * factor + half) * 4;
      if (analysis.data[p + 3] < VISIBLE_ALPHA) continue;
      setPixel(out, j * outWidth + i, analysis.data[p], analysis.data[p + 1], analysis.data[p + 2]);
    }
  return out;
}

/** Median of the first n bytes of a buffer (sorts them in place). For an even n this is the upper of the two middle values, as in pixel-tools. */
function median(values: Uint8Array, n: number): number {
  return values.subarray(0, n).sort()[n >> 1];
}

export function downsampleCellMedian(grid: CellGrid): Raster {
  const { analysis, factor, outWidth, outHeight } = grid;
  const out = createOutput(grid);
  const cell = factor * factor;
  const rs = new Uint8Array(cell), gs = new Uint8Array(cell), bs = new Uint8Array(cell);
  const d = analysis.data;
  for (let j = 0; j < outHeight; j++)
    for (let i = 0; i < outWidth; i++) {
      let n = 0;
      for (let y = j * factor; y < (j + 1) * factor; y++)
        for (let x = i * factor, p = (y * analysis.width + x) * 4; x < (i + 1) * factor; x++, p += 4) {
          if (d[p + 3] < VISIBLE_ALPHA) continue;
          rs[n] = d[p];
          gs[n] = d[p + 1];
          bs[n] = d[p + 2];
          n++;
        }
      // Transparent when most of the cell is; pixel-tools uses the same rule.
      if (n * 2 < cell) continue;
      setPixel(out, j * outWidth + i, median(rs, n), median(gs, n), median(bs, n));
    }
  return out;
}
