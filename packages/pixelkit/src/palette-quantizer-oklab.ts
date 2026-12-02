// Palette building in OKLab: weighted k-means over a colour histogram, started from a deterministic
// variance cut (split the cluster with the largest error along its widest axis, at its mean). No random
// numbers, so the same image always gives the same palette.
//
// This is the "Wu-style start, k-means finish" family, but the start is a plain variance cut, not Wu's
// optimal cut over cumulative moments. Each histogram bin weighs as many pixels as it holds.

import { paletteFromLab, srgbToOklab } from "./oklab-colour.ts";
import { VISIBLE_ALPHA, type Palette, type RgbaImage } from "./raster.ts";

const BINS = 32 * 32 * 32; // 5 bits per sRGB channel
const MAX_PASSES = 24;

interface Points {
  /** L, a, b per point: the mean OKLab colour of one histogram bin. */
  lab: Float32Array;
  weight: Float32Array;
  n: number;
}

/** One point per non-empty histogram bin, in bin order. */
function histogramPoints(r: RgbaImage): Points {
  const count = new Uint32Array(BINS);
  const sum = new Float64Array(BINS * 3);
  const lab = [0, 0, 0];
  const d = r.data;
  for (let p = 0; p < d.length; p += 4) {
    if (d[p + 3] < VISIBLE_ALPHA) continue;
    const bin = ((d[p] >> 3) << 10) | ((d[p + 1] >> 3) << 5) | (d[p + 2] >> 3);
    srgbToOklab(d[p], d[p + 1], d[p + 2], lab, 0);
    count[bin]++;
    sum[bin * 3] += lab[0];
    sum[bin * 3 + 1] += lab[1];
    sum[bin * 3 + 2] += lab[2];
  }
  let n = 0;
  for (let b = 0; b < BINS; b++) if (count[b]) n++;
  const out: Points = { lab: new Float32Array(n * 3), weight: new Float32Array(n), n };
  for (let b = 0, i = 0; b < BINS; b++) {
    if (!count[b]) continue;
    out.lab[i * 3] = sum[b * 3] / count[b];
    out.lab[i * 3 + 1] = sum[b * 3 + 1] / count[b];
    out.lab[i * 3 + 2] = sum[b * 3 + 2] / count[b];
    out.weight[i] = count[b];
    i++;
  }
  return out;
}

interface Cluster {
  members: number[];
  mean: number[];
  /** Weighted squared error per axis. */
  error: number[];
}

function describe(pts: Points, members: number[]): Cluster {
  const mean = [0, 0, 0];
  let total = 0;
  for (const i of members) {
    const w = pts.weight[i];
    total += w;
    for (let k = 0; k < 3; k++) mean[k] += pts.lab[i * 3 + k] * w;
  }
  for (let k = 0; k < 3; k++) mean[k] /= total || 1;
  const error = [0, 0, 0];
  for (const i of members)
    for (let k = 0; k < 3; k++) {
      const dv = pts.lab[i * 3 + k] - mean[k];
      error[k] += dv * dv * pts.weight[i];
    }
  return { members, mean, error };
}

/** Starting centres: split the worst cluster along its worst axis at its mean until there are `k`. */
function varianceCut(pts: Points, k: number): Float32Array {
  const clusters: Cluster[] = [describe(pts, Array.from({ length: pts.n }, (_, i) => i))];
  const unsplittable = new Set<Cluster>();
  while (clusters.length < k) {
    let pick: Cluster | null = null;
    let worst = 0;
    for (const c of clusters) {
      const e = c.error[0] + c.error[1] + c.error[2];
      if (!unsplittable.has(c) && c.members.length > 1 && e > worst) {
        worst = e;
        pick = c;
      }
    }
    if (!pick) break;
    const axis = pick.error[0] >= pick.error[1] && pick.error[0] >= pick.error[2] ? 0 : pick.error[1] >= pick.error[2] ? 1 : 2;
    const low: number[] = [];
    const high: number[] = [];
    for (const i of pick.members) (pts.lab[i * 3 + axis] <= pick.mean[axis] ? low : high).push(i);
    if (!low.length || !high.length) {
      unsplittable.add(pick);
      continue;
    }
    clusters.splice(clusters.indexOf(pick), 1, describe(pts, low), describe(pts, high));
  }
  const centres = new Float32Array(clusters.length * 3);
  clusters.forEach((c, j) => centres.set(c.mean, j * 3));
  return centres;
}

/** Lloyd iterations on the weighted points; stops when no point changes cluster. */
function refine(pts: Points, centres: Float32Array): void {
  const k = centres.length / 3;
  const owner = new Int32Array(pts.n).fill(-1);
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const sum = new Float64Array(k * 3);
    const total = new Float64Array(k);
    let moved = 0;
    for (let i = 0; i < pts.n; i++) {
      const L = pts.lab[i * 3], a = pts.lab[i * 3 + 1], b = pts.lab[i * 3 + 2];
      let bj = 0;
      let bd = Infinity;
      for (let j = 0; j < k; j++) {
        const dL = L - centres[j * 3], da = a - centres[j * 3 + 1], db = b - centres[j * 3 + 2];
        const dist = dL * dL + da * da + db * db;
        if (dist < bd) {
          bd = dist;
          bj = j;
        }
      }
      if (owner[i] !== bj) {
        owner[i] = bj;
        moved++;
      }
      const w = pts.weight[i];
      sum[bj * 3] += L * w;
      sum[bj * 3 + 1] += a * w;
      sum[bj * 3 + 2] += b * w;
      total[bj] += w;
    }
    for (let j = 0; j < k; j++) if (total[j] > 0) for (let c = 0; c < 3; c++) centres[j * 3 + c] = sum[j * 3 + c] / total[j];
    if (!moved) break;
  }
}

/**
 * Up to `colours` palette colours for the visible pixels (alpha ≥ 128) of a raster, clustered in OKLab.
 * The palette is sorted dark to light. Fewer colours come back when the image has fewer distinct ones.
 */
export function quantizeOklab(r: RgbaImage, colours: number): Palette {
  const pts = histogramPoints(r);
  if (pts.n === 0) return paletteFromLab([]);
  const centres = varianceCut(pts, Math.max(1, Math.min(colours, pts.n)));
  refine(pts, centres);
  return paletteFromLab(centres);
}
