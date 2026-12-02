// Palette-first downsampling. The palette already exists (built on the full-size analysis image). Every
// analysis pixel is first given its nearest palette colour; each output pixel then takes the palette colour
// that wins a weighted vote among the pixels of its cell. Nothing is averaged, so every output pixel is a
// palette colour and edges snap to one side or the other.
//
// A vote counts more near the middle of the cell, in proportion to the pixel's alpha and, when
// `detailPower` > 0, the further the pixel's colour is from the smoothed colour of the surrounding cells
// (the DPID idea applied to votes: small details get a louder voice).
//
// With an ordered dither mode, a cell whose two leading colours are close in votes alternates between them
// in a Bayer pattern, in proportion to the runner-up's share of the votes.

import { cellCoverage, COVERAGE_VISIBLE, type CellGrid } from "./analysis-cells.ts";
import { nearestLab, nearestRgb, rasterToOklab, srgbToOklab, type ColourSpace } from "./oklab-colour.ts";
import { orderedThreshold, type OrderedDitherMode } from "./ordered-dither.ts";
import { TRANSPARENT, type IndexedImage, type Palette } from "./raster.ts";

export interface PaletteVoteOptions {
  /** Space in which analysis pixels are matched to palette colours. Default "oklab". */
  colourSpace?: ColourSpace;
  /** Extra say for pixels that differ from their surroundings; 0 (default) turns it off. */
  detailPower?: number;
  /** Ordered dithering between a cell's two leading colours. Default: none. */
  dither?: { mode: OrderedDitherMode; strength: number } | null;
}

/** Width of the centre weighting as a share of the cell side. */
const CENTRE_SIGMA = 0.45;
/** Weight of a pixel that is exactly the local colour when detail weighting is on, so it still has a say. */
const DETAIL_FLOOR = 0.05;
const CACHE_BITS = 6; // nearest-colour answers are remembered per 6-bit-per-channel colour

/** Smoothed (3×3 [1 2 1]) mean OKLab colour of each cell, weighted by coverage. */
function cellGuide(grid: CellGrid, lab: Float32Array, coverage: Float32Array): Float32Array {
  const { analysis, factor, outWidth, outHeight } = grid;
  const mean = new Float32Array(outWidth * outHeight * 3);
  const d = analysis.data;
  for (let cj = 0; cj < outHeight; cj++)
    for (let ci = 0; ci < outWidth; ci++) {
      let L = 0, a = 0, b = 0, total = 0;
      for (let y = cj * factor; y < (cj + 1) * factor; y++)
        for (let x = ci * factor, i = y * analysis.width + x; x < (ci + 1) * factor; x++, i++) {
          const w = d[i * 4 + 3];
          L += lab[i * 3] * w;
          a += lab[i * 3 + 1] * w;
          b += lab[i * 3 + 2] * w;
          total += w;
        }
      if (total === 0) continue;
      mean.set([L / total, a / total, b / total], (cj * outWidth + ci) * 3);
    }
  const guide = new Float32Array(mean.length);
  for (let cj = 0; cj < outHeight; cj++)
    for (let ci = 0; ci < outWidth; ci++) {
      let L = 0, a = 0, b = 0, total = 0;
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          const ni = ci + di, nj = cj + dj;
          if (ni < 0 || nj < 0 || ni >= outWidth || nj >= outHeight) continue;
          const c = nj * outWidth + ni;
          const w = (2 - Math.abs(di)) * (2 - Math.abs(dj)) * coverage[c];
          L += mean[c * 3] * w;
          a += mean[c * 3 + 1] * w;
          b += mean[c * 3 + 2] * w;
          total += w;
        }
      if (total > 0) guide.set([L / total, a / total, b / total], (cj * outWidth + ci) * 3);
    }
  return guide;
}

/** Nearest palette index (in the given colour space) for every visible analysis pixel; -1 elsewhere. */
function labelPixels(grid: CellGrid, palette: Palette, space: ColourSpace): Int16Array {
  const d = grid.analysis.data;
  const labels = new Int16Array(d.length / 4).fill(-1);
  const cache = new Int16Array(1 << (CACHE_BITS * 3)).fill(-1);
  const shift = 8 - CACHE_BITS;
  const lab = [0, 0, 0];
  for (let i = 0, p = 0; p < d.length; i++, p += 4) {
    if (d[p + 3] === 0) continue;
    const key = ((d[p] >> shift) << (CACHE_BITS * 2)) | ((d[p + 1] >> shift) << CACHE_BITS) | (d[p + 2] >> shift);
    let j = cache[key];
    if (j < 0) {
      // Answer for the middle of the cache bucket, so it does not depend on which pixel asked first.
      const mid = (1 << shift) >> 1;
      const r = ((d[p] >> shift) << shift) | mid, g = ((d[p + 1] >> shift) << shift) | mid, b = ((d[p + 2] >> shift) << shift) | mid;
      if (space === "rgb") j = nearestRgb(palette, r, g, b);
      else {
        srgbToOklab(r, g, b, lab, 0);
        j = nearestLab(palette, lab[0], lab[1], lab[2]);
      }
      cache[key] = j;
    }
    labels[i] = j;
  }
  return labels;
}

/** One palette index per output pixel, chosen by a weighted vote of the cell's analysis pixels. */
export function downsamplePaletteVote(grid: CellGrid, palette: Palette, options: PaletteVoteOptions = {}): IndexedImage {
  const { analysis, factor, outWidth, outHeight } = grid;
  const space = options.colourSpace ?? "oklab";
  const detailPower = options.detailPower ?? 0;
  const dither = options.dither ?? null;
  const indices = new Int16Array(outWidth * outHeight).fill(TRANSPARENT);
  if (palette.size === 0) return { width: outWidth, height: outHeight, indices, palette };
  const coverage = cellCoverage(grid);
  const labels = labelPixels(grid, palette, space);
  const d = analysis.data;

  const centreWeight = new Float32Array(factor * factor);
  for (let y = 0; y < factor; y++)
    for (let x = 0; x < factor; x++) {
      const dx = (x + 0.5 - factor / 2) / (factor * CENTRE_SIGMA), dy = (y + 0.5 - factor / 2) / (factor * CENTRE_SIGMA);
      centreWeight[y * factor + x] = Math.exp(-(dx * dx + dy * dy));
    }

  let lab: Float32Array | null = null;
  let guide: Float32Array | null = null;
  let farthest = 1;
  if (detailPower > 0) {
    lab = rasterToOklab(analysis);
    guide = cellGuide(grid, lab, coverage);
    // Largest distance of any pixel from its cell's guide colour, to bring distances into 0–1.
    farthest = 0;
    for (let cj = 0; cj < outHeight; cj++)
      for (let ci = 0; ci < outWidth; ci++) {
        const g = (cj * outWidth + ci) * 3;
        for (let y = cj * factor; y < (cj + 1) * factor; y++)
          for (let x = ci * factor, i = y * analysis.width + x; x < (ci + 1) * factor; x++, i++) {
            if (labels[i] < 0) continue;
            farthest = Math.max(farthest, Math.hypot(lab[i * 3] - guide[g], lab[i * 3 + 1] - guide[g + 1], lab[i * 3 + 2] - guide[g + 2]));
          }
      }
    if (farthest === 0) farthest = 1;
  }

  const votes = new Float32Array(palette.size);
  for (let cj = 0; cj < outHeight; cj++)
    for (let ci = 0; ci < outWidth; ci++) {
      const c = cj * outWidth + ci;
      if (coverage[c] < COVERAGE_VISIBLE) continue;
      votes.fill(0);
      for (let y = 0; y < factor; y++)
        for (let x = 0; x < factor; x++) {
          const i = (cj * factor + y) * analysis.width + ci * factor + x;
          const label = labels[i];
          if (label < 0) continue;
          let w = centreWeight[y * factor + x] * d[i * 4 + 3];
          if (lab && guide) {
            const dist = Math.hypot(lab[i * 3] - guide[c * 3], lab[i * 3 + 1] - guide[c * 3 + 1], lab[i * 3 + 2] - guide[c * 3 + 2]) / farthest;
            w *= DETAIL_FLOOR + dist ** detailPower;
          }
          votes[label] += w;
        }
      let first = -1, second = -1;
      for (let j = 0; j < palette.size; j++) {
        if (votes[j] <= 0) continue;
        if (first < 0 || votes[j] > votes[first]) {
          second = first;
          first = j;
        } else if (second < 0 || votes[j] > votes[second]) second = j;
      }
      if (first < 0) continue;
      if (dither && second >= 0) {
        const share = votes[second] / (votes[first] + votes[second]);
        if (share * dither.strength > orderedThreshold(dither.mode, ci, cj)) first = second;
      }
      indices[c] = first;
    }
  return { width: outWidth, height: outHeight, indices, palette };
}
