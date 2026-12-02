// Cleanup of an indexed image, in three parts:
//  1. Alpha islands: small visible specks detached from the subject (matting debris) become transparent.
//  2. Orphans: a pixel with no same-coloured neighbour takes the commonest neighbouring colour, but only
//     when it is close in colour to it. A lone pixel that contrasts strongly (an eye glint, a gem, a
//     weapon tip) is kept: noise is low-contrast, intended detail is not.
//  3. Tiny clusters: a cluster of very few pixels that barely differs from a touching colour joins it.
// Parts 2 and 3 repeat until nothing changes or MAX_PASSES is reached. On ordinary images a second run
// changes nothing; a contrived image can still change after the last pass.

import { labelComponents } from "./connected-components.ts";
import { paletteDistance } from "./oklab-colour.ts";
import { TRANSPARENT, type IndexedImage, type Palette } from "./raster.ts";

export interface CleanupSettings {
  /** Largest OKLab distance at which a lone pixel or tiny cluster still counts as noise. */
  contrast: number;
  /** Clusters of at most this many pixels are candidates for merging. */
  maxClusterSize: number;
}

const MAX_PASSES = 8;
/** An island smaller than this many pixels, or than this share of the largest one, is debris. */
const ISLAND_MIN_PIXELS = 6;
const ISLAND_MIN_SHARE = 0.004;
/** A lone pixel on the silhouette (fewer visible neighbours than this) is left alone: it may be a tip. */
const ORPHAN_MIN_NEIGHBOURS = 5;
/** A tiny cluster needs at least this many touching pixels of other colours before it may be merged. */
const CLUSTER_MIN_TOUCHES = 3;
/** Tiny clusters are merged at a slightly stricter contrast than single pixels. */
const CLUSTER_CONTRAST_SHARE = 0.8;

function removeIslands(indices: Int16Array, width: number, height: number): void {
  const visible = Int8Array.from(indices, (c) => (c >= 0 ? 0 : -1));
  const { labels, sizes } = labelComponents(visible, width, height, true);
  if (sizes.length < 2) return;
  const largest = Math.max(...sizes);
  const limit = Math.max(ISLAND_MIN_PIXELS, Math.ceil(largest * ISLAND_MIN_SHARE));
  for (let i = 0; i < indices.length; i++) if (labels[i] >= 0 && sizes[labels[i]] < limit) indices[i] = TRANSPARENT;
}

/** Most frequent value of a short list; ties go to the lower value. */
function mode(values: number[]): number {
  let best = -1;
  let bestCount = 0;
  for (const v of values) {
    let count = 0;
    for (const u of values) if (u === v) count++;
    if (count > bestCount || (count === bestCount && v < best)) {
      best = v;
      bestCount = count;
    }
  }
  return best;
}

function recolourOrphans(indices: Int16Array, width: number, height: number, palette: Palette, contrast: number): number {
  const before = indices.slice();
  const around: number[] = [];
  let changed = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const c = before[i];
      if (c < 0) continue;
      around.length = 0;
      let alone = true;
      for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1) && alone; ny++)
        for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
          if (nx === x && ny === y) continue;
          const n = before[ny * width + nx];
          if (n === c) {
            alone = false;
            break;
          }
          if (n >= 0) around.push(n);
        }
      if (!alone || around.length < ORPHAN_MIN_NEIGHBOURS) continue;
      const target = mode(around);
      if (paletteDistance(palette, c, target) < contrast) {
        indices[i] = target;
        changed++;
      }
    }
  return changed;
}

function mergeTinyClusters(indices: Int16Array, width: number, height: number, palette: Palette, maxSize: number, contrast: number): number {
  const before = indices.slice();
  const { labels, sizes } = labelComponents(before, width, height, false);
  const members = new Map<number, number[]>();
  for (let i = 0; i < before.length; i++) {
    const label = labels[i];
    if (label < 0 || sizes[label] > maxSize) continue;
    const list = members.get(label);
    if (list) list.push(i);
    else members.set(label, [i]);
  }
  let changed = 0;
  for (const pixels of members.values()) {
    const c = before[pixels[0]];
    const touching: number[] = [];
    for (const i of pixels) {
      const x = i % width;
      const y = (i - x) / width;
      if (x > 0) touching.push(before[i - 1]);
      if (x < width - 1) touching.push(before[i + 1]);
      if (y > 0) touching.push(before[i - width]);
      if (y < height - 1) touching.push(before[i + width]);
    }
    const others = touching.filter((n) => n >= 0 && n !== c);
    if (others.length < CLUSTER_MIN_TOUCHES) continue;
    let best = -1;
    let bestD = Infinity;
    for (const n of others) {
      const d = paletteDistance(palette, c, n);
      if (d < bestD || (d === bestD && n < best)) {
        bestD = d;
        best = n;
      }
    }
    if (bestD < contrast) {
      for (const i of pixels) indices[i] = best;
      changed += pixels.length;
    }
  }
  return changed;
}

/** A cleaned copy of the image; the input is not changed. */
export function cleanupPixels(image: IndexedImage, settings: CleanupSettings): IndexedImage {
  const { width, height, palette } = image;
  const indices = image.indices.slice();
  removeIslands(indices, width, height);
  const maxSize = Math.max(1, Math.round(settings.maxClusterSize));
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const changed =
      recolourOrphans(indices, width, height, palette, settings.contrast) +
      mergeTinyClusters(indices, width, height, palette, maxSize, settings.contrast * CLUSTER_CONTRAST_SHARE);
    if (!changed) break;
  }
  return { width, height, indices, palette };
}
