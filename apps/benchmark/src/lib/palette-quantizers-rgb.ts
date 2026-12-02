// Palette building in plain RGB: the two baselines.
//  - "median-cut-rgb": textbook median cut (split the widest box at its median, one mean colour per box).
//  - "median-cut-kmeans-rgb": the quantizer pixel-tools uses today (src/lib/pixel/palette-quantizer.ts):
//    median cut with green weighted 1.2 and boxes scored by range × √count, then 4 k-means passes.

import { paletteFromRgb } from "@techbypixel/pixelkit";
import { VISIBLE_ALPHA, type Palette, type Raster } from "@techbypixel/pixelkit";

const MAX_SAMPLES = 60000;

/** RGB of the visible pixels, 3 floats per sample. Large images are sampled at a fixed stride. */
export function visibleRgbSamples(r: Raster): { px: Float32Array; n: number } {
  const total = r.width * r.height;
  let visible = 0;
  for (let i = 0; i < total; i++) if (r.data[i * 4 + 3] >= VISIBLE_ALPHA) visible++;
  const step = Math.max(1, Math.ceil(visible / MAX_SAMPLES));
  const px = new Float32Array(Math.ceil(visible / step) * 3 + 3);
  let n = 0;
  let seen = 0;
  for (let i = 0; i < total; i++) {
    if (r.data[i * 4 + 3] < VISIBLE_ALPHA) continue;
    if (seen++ % step) continue;
    px[n * 3] = r.data[i * 4];
    px[n * 3 + 1] = r.data[i * 4 + 1];
    px[n * 3 + 2] = r.data[i * 4 + 2];
    n++;
  }
  return { px, n };
}

interface Box {
  idx: Int32Array;
  channel: number;
  range: number;
}

function measureBox(px: Float32Array, idx: Int32Array, greenWeight: number): Box {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const i of idx)
    for (let k = 0; k < 3; k++) {
      const v = px[i * 3 + k];
      if (v < lo[k]) lo[k] = v;
      if (v > hi[k]) hi[k] = v;
    }
  const range = [hi[0] - lo[0], (hi[1] - lo[1]) * greenWeight, hi[2] - lo[2]];
  const channel = range[0] >= range[1] && range[0] >= range[2] ? 0 : range[1] >= range[2] ? 1 : 2;
  return { idx, channel, range: range[channel] };
}

interface MedianCutOptions {
  greenWeight: number;
  /** Score boxes by range × √count (pixel-tools) instead of range alone (textbook). */
  countWeighted: boolean;
  kmeansPasses: number;
}

function medianCut(px: Float32Array, n: number, colours: number, opt: MedianCutOptions): Palette {
  if (n === 0) return paletteFromRgb([]);
  const boxes: Box[] = [measureBox(px, Int32Array.from({ length: n }, (_, i) => i), opt.greenWeight)];
  while (boxes.length < colours) {
    let pick = -1;
    let best = 0;
    boxes.forEach((b, i) => {
      const score = opt.countWeighted ? b.range * Math.sqrt(b.idx.length) : b.range;
      if (b.idx.length > 1 && score > best) {
        best = score;
        pick = i;
      }
    });
    if (pick < 0) break;
    const { idx, channel } = boxes[pick];
    // Sort by the split channel; equal values keep sample order, so the result does not depend on the engine's sort.
    idx.sort((p, q) => px[p * 3 + channel] - px[q * 3 + channel] || p - q);
    const mid = idx.length >> 1;
    boxes.splice(pick, 1, measureBox(px, idx.slice(0, mid), opt.greenWeight), measureBox(px, idx.slice(mid), opt.greenWeight));
  }
  const centres = new Float64Array(boxes.length * 3);
  boxes.forEach((b, j) => {
    for (const i of b.idx) for (let k = 0; k < 3; k++) centres[j * 3 + k] += px[i * 3 + k];
    for (let k = 0; k < 3; k++) centres[j * 3 + k] /= b.idx.length;
  });
  const k = boxes.length;
  for (let pass = 0; pass < opt.kmeansPasses; pass++) {
    const sum = new Float64Array(k * 3);
    const count = new Uint32Array(k);
    for (let i = 0; i < n; i++) {
      let bj = 0;
      let bd = Infinity;
      for (let j = 0; j < k; j++) {
        const x = px[i * 3] - centres[j * 3], y = px[i * 3 + 1] - centres[j * 3 + 1], z = px[i * 3 + 2] - centres[j * 3 + 2];
        const d = x * x + y * y + z * z;
        if (d < bd) {
          bd = d;
          bj = j;
        }
      }
      sum[bj * 3] += px[i * 3];
      sum[bj * 3 + 1] += px[i * 3 + 1];
      sum[bj * 3 + 2] += px[i * 3 + 2];
      count[bj]++;
    }
    for (let j = 0; j < k; j++) if (count[j]) for (let c = 0; c < 3; c++) centres[j * 3 + c] = sum[j * 3 + c] / count[j];
  }
  return paletteFromRgb(Array.from(centres, (v) => Math.max(0, Math.min(255, Math.round(v)))));
}

/** Textbook median cut in RGB. */
export function medianCutRgb(r: Raster, colours: number): Palette {
  const { px, n } = visibleRgbSamples(r);
  return medianCut(px, n, colours, { greenWeight: 1, countWeighted: false, kmeansPasses: 0 });
}

/** The quantizer pixel-tools uses today: weighted median cut refined by 4 k-means passes, all in RGB. */
export function medianCutKmeansRgb(r: Raster, colours: number): Palette {
  const { px, n } = visibleRgbSamples(r);
  return medianCut(px, n, colours, { greenWeight: 1.2, countWeighted: true, kmeansPasses: 4 });
}
