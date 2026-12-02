// Writing the small full-colour image that the benchmark's experimental downsampling methods produce.

import { createRaster, type CellGrid, type Raster } from "@techbypixel/pixelkit";

/** An empty output raster for a grid. */
export function createOutput(grid: CellGrid): Raster {
  return createRaster(grid.outWidth, grid.outHeight);
}

/** Write one opaque output pixel. */
export function setPixel(out: Raster, index: number, r: number, g: number, b: number): void {
  const p = index * 4;
  out.data[p] = r;
  out.data[p + 1] = g;
  out.data[p + 2] = b;
  out.data[p + 3] = 255;
}
