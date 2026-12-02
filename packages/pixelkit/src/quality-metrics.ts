// Simple, countable properties of a finished sprite. They describe how fragmented the image is, not how
// good it looks: a flat blob with no detail scores perfectly. Read them next to the image, never instead of it.

import { labelComponents } from "./connected-components.ts";
import type { RgbaImage } from "./raster.ts";

export interface QualityMetrics {
  /** Distinct colours among the visible pixels. */
  colours: number;
  /** Visible pixels. */
  opaquePixels: number;
  /** Pixels whose alpha is neither 0 nor 255. A sprite should have none. */
  semiTransparent: number;
  /** Share of visible pixels with no same-coloured pixel among their 8 neighbours, 0–100. */
  orphanPct: number;
  /** Share of visible pixels that sit in a 4-connected same-colour cluster of 1 or 2 pixels, 0–100. */
  tinyClusterPct: number;
  /** 4-connected same-colour clusters per 1000 visible pixels. */
  clustersPer1000: number;
}

/** A cluster of at most this many pixels counts as "tiny". */
const TINY_CLUSTER = 2;

/** Countable properties of a finished sprite. */
export function measureQuality(image: RgbaImage): QualityMetrics {
  const { width, height, data } = image;
  const total = width * height;
  // One number per pixel: the packed colour for fully opaque pixels, -1 for everything else.
  const keys = new Int32Array(total);
  const seen = new Set<number>();
  let opaquePixels = 0;
  let semiTransparent = 0;
  for (let i = 0, p = 0; i < total; i++, p += 4) {
    const a = data[p + 3];
    if (a > 0 && a < 255) semiTransparent++;
    if (a === 255) {
      keys[i] = (data[p] << 16) | (data[p + 1] << 8) | data[p + 2];
      seen.add(keys[i]);
      opaquePixels++;
    } else keys[i] = -1;
  }

  let orphans = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const key = keys[y * width + x];
      if (key < 0) continue;
      let alone = true;
      for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1) && alone; ny++)
        for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++)
          if ((nx !== x || ny !== y) && keys[ny * width + nx] === key) {
            alone = false;
            break;
          }
      if (alone) orphans++;
    }

  const { sizes } = labelComponents(keys, width, height, false);
  let tiny = 0;
  for (const size of sizes) if (size <= TINY_CLUSTER) tiny += size;

  const share = (n: number) => (opaquePixels ? (100 * n) / opaquePixels : 0);
  return {
    colours: seen.size,
    opaquePixels,
    semiTransparent,
    orphanPct: share(orphans),
    tinyClusterPct: share(tiny),
    clustersPer1000: opaquePixels ? (1000 * sizes.length) / opaquePixels : 0,
  };
}
