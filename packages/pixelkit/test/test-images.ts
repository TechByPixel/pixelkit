// Small synthetic images for the tests, built in code so no fixture files are needed.
// The benchmark app's tests reuse these helpers.

import type { CellGrid } from "../src/analysis-cells.ts";
import { paletteFromRgb } from "../src/oklab-colour.ts";
import { createRaster, TRANSPARENT, type IndexedImage, type Raster } from "../src/raster.ts";

export type Rgb = [number, number, number];

/** A raster painted by a function; return null for a transparent pixel. */
export function paint(width: number, height: number, colourAt: (x: number, y: number) => Rgb | null): Raster {
  const r = createRaster(width, height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const c = colourAt(x, y);
      if (!c) continue;
      r.data.set([c[0], c[1], c[2], 255], (y * width + x) * 4);
    }
  return r;
}

/** A cell grid over a painted analysis image. */
export function gridOf(outWidth: number, outHeight: number, factor: number, colourAt: (x: number, y: number) => Rgb | null): CellGrid {
  return { analysis: paint(outWidth * factor, outHeight * factor, colourAt), factor, outWidth, outHeight };
}

/** The colour of one pixel as [r, g, b, a]. */
export function pixel(r: Raster, x: number, y: number): number[] {
  return Array.from(r.data.subarray((y * r.width + x) * 4, (y * r.width + x) * 4 + 4));
}

/**
 * An indexed image from rows of characters: "." is transparent, a digit is the colour at that position of
 * `colours`. (The palette itself is sorted dark to light; the digits keep meaning what the test says.)
 */
export function indexed(rows: string[], colours: Rgb[]): IndexedImage {
  const sorted = paletteFromRgb(colours.flat());
  const position = colours.map((c) => {
    for (let j = 0; j < sorted.size; j++) if (sorted.rgb[j * 3] === c[0] && sorted.rgb[j * 3 + 1] === c[1] && sorted.rgb[j * 3 + 2] === c[2]) return j;
    throw new Error("colour missing from palette");
  });
  const width = rows[0].length;
  const indices = new Int16Array(width * rows.length).fill(TRANSPARENT);
  rows.forEach((row, y) => {
    for (let x = 0; x < width; x++) if (row[x] !== ".") indices[y * width + x] = position[Number(row[x])];
  });
  return { width, height: rows.length, indices, palette: sorted };
}

/** The rows-of-characters form of an indexed image, using the test's colour order. */
export function rowsOf(image: IndexedImage, colours: Rgb[]): string[] {
  const rows: string[] = [];
  for (let y = 0; y < image.height; y++) {
    let row = "";
    for (let x = 0; x < image.width; x++) {
      const c = image.indices[y * image.width + x];
      if (c < 0) row += ".";
      else {
        const rgb: Rgb = [image.palette.rgb[c * 3], image.palette.rgb[c * 3 + 1], image.palette.rgb[c * 3 + 2]];
        row += String(colours.findIndex((k) => k[0] === rgb[0] && k[1] === rgb[1] && k[2] === rgb[2]));
      }
    }
    rows.push(row);
  }
  return rows;
}

/** A source picture with a transparent border, flat areas, a gradient and thin stripes: enough to exercise every stage. */
export function sampleSource(): Raster {
  return paint(120, 160, (x, y) => {
    const dx = (x - 60) / 44, dy = (y - 80) / 66;
    if (dx * dx + dy * dy > 1) return null;
    if (y % 23 === 0) return [20, 16, 30];
    if (x < 50) return [200 - y, 60, 60];
    if (y < 70) return [70, 90, 190];
    return [230, 190 - Math.floor(x / 2), 60];
  });
}
