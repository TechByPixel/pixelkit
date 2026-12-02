// Turning a small full-colour image into palette indices, with optional dithering.
//  - none: every pixel takes its nearest palette colour.
//  - Bayer 4×4 / 8×8: a position-only threshold nudges the colour before the nearest search. Stable between
//    animation frames, because a pixel's result depends only on its own colour and position.
//  - Floyd–Steinberg: error diffusion in linear light, serpentine scan. For stills only.
// Pixels below the visibility threshold become transparent; all others become fully opaque.

import {
  linearToOklab,
  linearToSrgbByte,
  nearestLab,
  nearestRgb,
  orderedThreshold,
  srgbToOklab,
  TRANSPARENT,
  VISIBLE_ALPHA,
  type ColourSpace,
  type IndexedImage,
  type Palette,
  type Raster,
} from "@techbypixel/pixelkit";
import { SRGB_TO_LINEAR } from "./srgb-linear-table.ts";
import type { DitherMode, DitherSettings } from "./pipeline-config.ts";

/** Ordered-dither threshold (0–1) for a pixel position, or null when the mode is not an ordered one. */
function thresholdFor(mode: DitherMode, x: number, y: number): number | null {
  return mode === "bayer-4" || mode === "bayer-8" ? orderedThreshold(mode, x, y) : null;
}

/** Mean distance from each palette colour to its closest other colour: how far a threshold may push. */
function paletteSpread(palette: Palette, space: ColourSpace): number {
  if (palette.size < 2) return 0;
  const v: ArrayLike<number> = space === "rgb" ? palette.rgb : palette.lab;
  let total = 0;
  for (let i = 0; i < palette.size; i++) {
    let best = Infinity;
    for (let j = 0; j < palette.size; j++) {
      if (i === j) continue;
      const d = Math.hypot(v[i * 3] - v[j * 3], v[i * 3 + 1] - v[j * 3 + 1], v[i * 3 + 2] - v[j * 3 + 2]);
      if (d < best) best = d;
    }
    total += best;
  }
  return total / palette.size;
}

function mapOrdered(low: Raster, palette: Palette, space: ColourSpace, dither: DitherSettings, indices: Int16Array): void {
  const push = paletteSpread(palette, space) * dither.strength;
  const lab = [0, 0, 0];
  for (let y = 0, i = 0, p = 0; y < low.height; y++)
    for (let x = 0; x < low.width; x++, i++, p += 4) {
      if (low.data[p + 3] < VISIBLE_ALPHA) continue;
      const t = thresholdFor(dither.mode, x, y);
      const nudge = t === null ? 0 : (t - 0.5) * push;
      if (space === "rgb") {
        indices[i] = nearestRgb(palette, low.data[p] + nudge, low.data[p + 1] + nudge, low.data[p + 2] + nudge);
      } else {
        srgbToOklab(low.data[p], low.data[p + 1], low.data[p + 2], lab, 0);
        indices[i] = nearestLab(palette, lab[0] + nudge, lab[1], lab[2]);
      }
    }
}

function mapErrorDiffusion(low: Raster, palette: Palette, space: ColourSpace, strength: number, indices: Int16Array): void {
  const { width: w, height: h, data } = low;
  const lin = new Float32Array(w * h * 3);
  for (let i = 0, p = 0; i < w * h; i++, p += 4) {
    lin[i * 3] = SRGB_TO_LINEAR[data[p]];
    lin[i * 3 + 1] = SRGB_TO_LINEAR[data[p + 1]];
    lin[i * 3 + 2] = SRGB_TO_LINEAR[data[p + 2]];
  }
  const lab = [0, 0, 0];
  const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const spread = (x: number, y: number, er: number, eg: number, eb: number, share: number) => {
    if (x < 0 || x >= w || y >= h || data[(y * w + x) * 4 + 3] < VISIBLE_ALPHA) return;
    const q = (y * w + x) * 3;
    lin[q] += er * share;
    lin[q + 1] += eg * share;
    lin[q + 2] += eb * share;
  };
  for (let y = 0; y < h; y++) {
    const dir = y % 2 === 0 ? 1 : -1;
    for (let step = 0, x = dir > 0 ? 0 : w - 1; step < w; step++, x += dir) {
      const i = y * w + x;
      if (data[i * 4 + 3] < VISIBLE_ALPHA) continue;
      const r = clamp(lin[i * 3]), g = clamp(lin[i * 3 + 1]), b = clamp(lin[i * 3 + 2]);
      let j: number;
      if (space === "rgb") j = nearestRgb(palette, linearToSrgbByte(r), linearToSrgbByte(g), linearToSrgbByte(b));
      else {
        linearToOklab(r, g, b, lab, 0);
        j = nearestLab(palette, lab[0], lab[1], lab[2]);
      }
      indices[i] = j;
      const er = (r - SRGB_TO_LINEAR[palette.rgb[j * 3]]) * strength;
      const eg = (g - SRGB_TO_LINEAR[palette.rgb[j * 3 + 1]]) * strength;
      const eb = (b - SRGB_TO_LINEAR[palette.rgb[j * 3 + 2]]) * strength;
      spread(x + dir, y, er, eg, eb, 7 / 16);
      spread(x - dir, y + 1, er, eg, eb, 3 / 16);
      spread(x, y + 1, er, eg, eb, 5 / 16);
      spread(x + dir, y + 1, er, eg, eb, 1 / 16);
    }
  }
}

/** Palette index for every visible pixel of a small full-colour image. */
export function mapToPalette(low: Raster, palette: Palette, space: ColourSpace, dither: DitherSettings): IndexedImage {
  const indices = new Int16Array(low.width * low.height).fill(TRANSPARENT);
  if (palette.size > 0) {
    if (dither.mode === "floyd-steinberg") mapErrorDiffusion(low, palette, space, dither.strength, indices);
    else mapOrdered(low, palette, space, dither, indices);
  }
  return { width: low.width, height: low.height, indices, palette };
}
