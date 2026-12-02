// Optional step before downsampling: widen thin dark features on light ground, and thin light features on
// dark ground, so they still own a majority of a cell when the image is reduced. Without it, a line thinner
// than half a cell loses every vote and disappears.
//
// For each pixel we look at the lightness range around it (about two cells wide). Where the local mean sits
// near the bright end, the ground is bright and dark features are the minority: the pixel takes the colour
// of the darkest pixel within the expansion radius. Near the dark end it takes the brightest one. In flat
// areas, and where neither side dominates, the pixel is left as it is. Alpha is never changed, so the
// silhouette stays where it was.
//
// Written from the published description of PixelOE's "contrast-aware outline expansion" (KohakuBlueleaf,
// 2024). Independent implementation of the idea, with hard switches where PixelOE blends; not a port.

import { rasterToOklab } from "@techbypixel/pixelkit";
import type { Raster } from "@techbypixel/pixelkit";

/** Lightness range (OKLab L) below which the neighbourhood counts as flat. */
const MIN_CONTRAST = 0.12;
/** Position of the local mean within the local range above which the ground counts as bright (and below 1 − this, dark). */
const BRIGHT_GROUND = 0.6;

/**
 * For every pixel, the index of the visible pixel with the lowest (or highest) lightness inside the square
 * window of the given radius, or -1 when the window holds no visible pixel. Done as a row pass then a column pass.
 */
function extremeIndex(L: Float32Array, visible: Uint8Array, width: number, height: number, radius: number, wantMin: boolean): Int32Array {
  const better = (a: number, b: number) => (wantMin ? a < b : a > b);
  const rows = new Int32Array(width * height).fill(-1);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      let best = -1;
      for (let nx = Math.max(0, x - radius), end = Math.min(width - 1, x + radius); nx <= end; nx++) {
        const n = y * width + nx;
        if (visible[n] && (best < 0 || better(L[n], L[best]))) best = n;
      }
      rows[y * width + x] = best;
    }
  const out = new Int32Array(width * height).fill(-1);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      let best = -1;
      for (let ny = Math.max(0, y - radius), end = Math.min(height - 1, y + radius); ny <= end; ny++) {
        const n = rows[ny * width + x];
        if (n >= 0 && (best < 0 || better(L[n], L[best]))) best = n;
      }
      out[y * width + x] = best;
    }
  return out;
}

/** Mean lightness of the visible pixels in the square window around each pixel, by summed-area table. */
function localMean(L: Float32Array, visible: Uint8Array, width: number, height: number, radius: number): Float32Array {
  const stride = width + 1;
  const sum = new Float64Array(stride * (height + 1));
  const count = new Float64Array(stride * (height + 1));
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const o = (y + 1) * stride + x + 1;
      sum[o] = sum[o - 1] + sum[o - stride] - sum[o - stride - 1] + (visible[i] ? L[i] : 0);
      count[o] = count[o - 1] + count[o - stride] - count[o - stride - 1] + visible[i];
    }
  const mean = new Float32Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - radius), x1 = Math.min(width, x + radius + 1);
      const y0 = Math.max(0, y - radius), y1 = Math.min(height, y + radius + 1);
      const a = y0 * stride + x0, b = y0 * stride + x1, c = y1 * stride + x0, e = y1 * stride + x1;
      const n = count[e] - count[b] - count[c] + count[a];
      mean[y * width + x] = n > 0 ? (sum[e] - sum[b] - sum[c] + sum[a]) / n : 0;
    }
  return mean;
}

/**
 * A copy of the analysis image with thin features widened by about `thickness` output pixels in total.
 * `factor` is the number of analysis pixels per output pixel side.
 */
export function expandOutlines(analysis: Raster, factor: number, thickness: number): Raster {
  const { width, height, data } = analysis;
  const total = width * height;
  const lab = rasterToOklab(analysis);
  const L = new Float32Array(total);
  const visible = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    L[i] = lab[i * 3];
    visible[i] = data[i * 4 + 3] > 0 ? 1 : 0;
  }
  const grow = Math.max(1, Math.round((thickness * factor) / 2));
  const around = Math.max(grow, factor);
  const lowest = extremeIndex(L, visible, width, height, around, true);
  const highest = extremeIndex(L, visible, width, height, around, false);
  const mean = localMean(L, visible, width, height, around);
  const darkest = grow === around ? lowest : extremeIndex(L, visible, width, height, grow, true);
  const brightest = grow === around ? highest : extremeIndex(L, visible, width, height, grow, false);

  const out: Raster = { width, height, data: new Uint8ClampedArray(data) };
  for (let i = 0; i < total; i++) {
    if (!visible[i]) continue;
    const lo = L[lowest[i]];
    const hi = L[highest[i]];
    const range = hi - lo;
    if (range < MIN_CONTRAST) continue;
    const position = (mean[i] - lo) / range;
    const source = position >= BRIGHT_GROUND ? darkest[i] : position <= 1 - BRIGHT_GROUND ? brightest[i] : -1;
    if (source < 0 || source === i) continue;
    out.data[i * 4] = data[source * 4];
    out.data[i * 4 + 1] = data[source * 4 + 1];
    out.data[i * 4 + 2] = data[source * 4 + 2];
  }
  return out;
}
