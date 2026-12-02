// K-centroid downsampling: inside each cell, group the visible pixels into k colour clusters and take the
// centre of the largest one. A minority colour (the far side of an edge, a stray highlight) is ignored
// instead of being mixed in, so edges stay crisp and flat areas stay flat. The colour is still a local
// mean, not a palette colour; the palette step follows.
//
// Written from the published description of the idea (Astropulse's "K-Centroid"); no code was copied.

import { cellCoverage, COVERAGE_VISIBLE, type CellGrid } from "@techbypixel/pixelkit";
import { createOutput, setPixel } from "./cell-output.ts";
import { oklabToSrgb, srgbToOklab } from "@techbypixel/pixelkit";
import type { Raster } from "@techbypixel/pixelkit";

const LLOYD_PASSES = 4;

export function downsampleKCentroid(grid: CellGrid, centroids: number): Raster {
  const { analysis, factor, outWidth, outHeight } = grid;
  const out = createOutput(grid);
  const coverage = cellCoverage(grid);
  const k = Math.max(2, Math.min(4, Math.round(centroids)));
  const cell = factor * factor;
  const lab = new Float32Array(cell * 3);
  const owner = new Uint8Array(cell);
  const centre = new Float32Array(k * 3);
  const sum = new Float64Array(k * 3);
  const count = new Uint32Array(k);
  const rgb = [0, 0, 0];
  const d = analysis.data;

  const distance = (i: number, j: number) => {
    const dL = lab[i * 3] - centre[j * 3], da = lab[i * 3 + 1] - centre[j * 3 + 1], db = lab[i * 3 + 2] - centre[j * 3 + 2];
    return dL * dL + da * da + db * db;
  };

  for (let cj = 0; cj < outHeight; cj++)
    for (let ci = 0; ci < outWidth; ci++) {
      const c = cj * outWidth + ci;
      if (coverage[c] < COVERAGE_VISIBLE) continue;
      let n = 0;
      for (let y = cj * factor; y < (cj + 1) * factor; y++)
        for (let x = ci * factor, p = (y * analysis.width + x) * 4; x < (ci + 1) * factor; x++, p += 4) {
          if (d[p + 3] === 0) continue;
          srgbToOklab(d[p], d[p + 1], d[p + 2], lab, n * 3);
          n++;
        }
      if (n === 0) continue;

      // Starting centres without random numbers: the darkest sample, then repeatedly the sample that is
      // furthest from every centre chosen so far.
      let first = 0;
      for (let i = 1; i < n; i++) if (lab[i * 3] < lab[first * 3]) first = i;
      centre.set(lab.subarray(first * 3, first * 3 + 3), 0);
      let used = 1;
      while (used < k) {
        let far = -1;
        let farD = 0;
        for (let i = 0; i < n; i++) {
          let near = Infinity;
          for (let j = 0; j < used; j++) near = Math.min(near, distance(i, j));
          if (near > farD) {
            farD = near;
            far = i;
          }
        }
        if (far < 0) break; // fewer distinct colours than k
        centre.set(lab.subarray(far * 3, far * 3 + 3), used * 3);
        used++;
      }

      for (let pass = 0; pass < LLOYD_PASSES; pass++) {
        sum.fill(0);
        count.fill(0);
        for (let i = 0; i < n; i++) {
          let best = 0;
          let bestD = Infinity;
          for (let j = 0; j < used; j++) {
            const dist = distance(i, j);
            if (dist < bestD) {
              bestD = dist;
              best = j;
            }
          }
          owner[i] = best;
          sum[best * 3] += lab[i * 3];
          sum[best * 3 + 1] += lab[i * 3 + 1];
          sum[best * 3 + 2] += lab[i * 3 + 2];
          count[best]++;
        }
        for (let j = 0; j < used; j++) if (count[j]) for (let t = 0; t < 3; t++) centre[j * 3 + t] = sum[j * 3 + t] / count[j];
      }

      // Clusters of equal size: the one seeded first wins, which is the darker one. On a cell split exactly
      // in half by an edge the result is therefore the dark side, whichever way the edge faces.
      let winner = 0;
      for (let j = 1; j < used; j++) if (count[j] > count[winner]) winner = j;
      oklabToSrgb(centre[winner * 3], centre[winner * 3 + 1], centre[winner * 3 + 2], rgb, 0);
      setPixel(out, c, rgb[0], rgb[1], rgb[2]);
    }
  return out;
}
