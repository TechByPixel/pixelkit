// Step 1 of every pipeline: cut the subject out of the source, decide the output frame, and resample the
// subject to `factor` × the output size ("analysis resolution"). After this every output pixel corresponds
// to a square cell of factor × factor analysis pixels, whatever the size of the source was.

import { linearToSrgbByte, SRGB_TO_LINEAR } from "./oklab-colour.ts";
import { createRaster, VISIBLE_ALPHA, type Raster, type RgbaImage } from "./raster.ts";

/** Transparent pixels kept around the subject in the output frame, so an outline has room. */
export const FRAME_MARGIN = 2;

export interface FrameSettings {
  /** Height of the output frame in pixels, including the margin on both sides. At least 2 × FRAME_MARGIN + 1. */
  targetHeight: number;
  /** Analysis pixels per output pixel side. Lowered automatically when the source has fewer pixels than that. */
  analysisFactor: number;
  /** Largest frame width or height allowed; a larger frame throws a RangeError before any memory is taken. */
  maxSide?: number;
}

export interface FramedSubject {
  /** The subject at analysis resolution: (outWidth × factor) by (outHeight × factor), straight alpha. */
  analysis: Raster<ArrayBuffer>;
  /** Analysis pixels per output pixel side. */
  factor: number;
  outWidth: number;
  outHeight: number;
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Box around the visible pixels (x1 and y1 exclusive); the whole image when nothing is visible. */
export function subjectBox(source: RgbaImage): Box {
  const { width, height, data } = source;
  let x0 = width, y0 = height, x1 = 0, y1 = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0, p = y * width * 4 + 3; x < width; x++, p += 4) {
      if (data[p] < VISIBLE_ALPHA) continue;
      if (x < x0) x0 = x;
      if (x >= x1) x1 = x + 1;
      if (y < y0) y0 = y;
      if (y >= y1) y1 = y + 1;
    }
  return x1 > x0 && y1 > y0 ? { x0, y0, x1, y1 } : { x0: 0, y0: 0, x1: width, y1: height };
}

/**
 * Area-resample one axis: `count` destination samples cover the source span [start, start + length).
 * Each destination sample is the coverage-weighted mean of the source samples it overlaps.
 * `src` and `dst` hold 4 floats per sample (premultiplied linear r, g, b and alpha).
 */
function resampleAxis(src: Float32Array, srcStride: number, srcStep: number, start: number, length: number, dst: Float32Array, dstStep: number, count: number, lines: number, dstStride: number): void {
  const scale = length / count;
  for (let k = 0; k < count; k++) {
    const from = start + k * scale;
    const to = from + scale;
    const first = Math.floor(from);
    const last = Math.min(Math.ceil(to), start + length) - 1;
    for (let line = 0; line < lines; line++) {
      let r = 0, g = 0, b = 0, a = 0, weight = 0;
      for (let s = first; s <= last; s++) {
        const w = Math.min(to, s + 1) - Math.max(from, s);
        if (w <= 0) continue;
        const p = line * srcStride + s * srcStep;
        r += src[p] * w;
        g += src[p + 1] * w;
        b += src[p + 2] * w;
        a += src[p + 3] * w;
        weight += w;
      }
      const q = line * dstStride + k * dstStep;
      const inv = weight > 0 ? 1 / weight : 0;
      dst[q] = r * inv;
      dst[q + 1] = g * inv;
      dst[q + 2] = b * inv;
      dst[q + 3] = a * inv;
    }
  }
}

/** Cut out the subject and resample it to analysis resolution. */
export function frameSubject(source: RgbaImage, settings: FrameSettings): FramedSubject {
  const box = subjectBox(source);
  const boxW = box.x1 - box.x0;
  const boxH = box.y1 - box.y0;
  const outHeight = Math.max(FRAME_MARGIN * 2 + 1, Math.round(settings.targetHeight));
  const innerH = outHeight - FRAME_MARGIN * 2;
  const innerW = Math.max(1, Math.round((boxW * innerH) / boxH));
  const outWidth = innerW + FRAME_MARGIN * 2;
  if (settings.maxSide !== undefined && (outWidth > settings.maxSide || outHeight > settings.maxSide))
    throw new RangeError(
      `The frame would be ${outWidth}×${outHeight} px; the limit is ${settings.maxSide} px per side. ` +
        `Use a smaller height, or crop the picture if the subject is very wide.`,
    );
  // Never ask for more analysis pixels than the source has: that would only blur it.
  const factor = Math.max(1, Math.min(Math.round(settings.analysisFactor), Math.floor(boxH / innerH)));
  const aw = innerW * factor;
  const ah = innerH * factor;

  // Source as premultiplied linear light, so resampling neither darkens edges nor bleeds hidden colours.
  const lin = new Float32Array(boxW * boxH * 4);
  for (let y = 0; y < boxH; y++)
    for (let x = 0, p = ((y + box.y0) * source.width + box.x0) * 4, q = y * boxW * 4; x < boxW; x++, p += 4, q += 4) {
      const a = source.data[p + 3] / 255;
      lin[q] = SRGB_TO_LINEAR[source.data[p]] * a;
      lin[q + 1] = SRGB_TO_LINEAR[source.data[p + 1]] * a;
      lin[q + 2] = SRGB_TO_LINEAR[source.data[p + 2]] * a;
      lin[q + 3] = a;
    }
  const horizontal = new Float32Array(aw * boxH * 4);
  resampleAxis(lin, boxW * 4, 4, 0, boxW, horizontal, 4, aw, boxH, aw * 4);
  const both = new Float32Array(aw * ah * 4);
  // Second pass runs down the columns: a "line" is a column, a step along it is one row.
  resampleAxis(horizontal, 4, aw * 4, 0, boxH, both, aw * 4, ah, aw, 4);

  const analysis = createRaster(outWidth * factor, outHeight * factor);
  const offset = FRAME_MARGIN * factor;
  for (let y = 0; y < ah; y++)
    for (let x = 0, q = y * aw * 4, p = ((y + offset) * analysis.width + offset) * 4; x < aw; x++, q += 4, p += 4) {
      const a = both[q + 3];
      if (a <= 0) continue;
      analysis.data[p] = linearToSrgbByte(both[q] / a);
      analysis.data[p + 1] = linearToSrgbByte(both[q + 1] / a);
      analysis.data[p + 2] = linearToSrgbByte(both[q + 2] / a);
      analysis.data[p + 3] = Math.round(a * 255);
    }
  return { analysis, factor, outWidth, outHeight };
}
