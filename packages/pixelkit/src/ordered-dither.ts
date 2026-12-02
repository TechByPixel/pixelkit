// Ordered (Bayer) dithering thresholds. A pixel's result depends only on its own colour and position, so
// the pattern stays still between animation frames, unlike error diffusion.

/** The ordered dither patterns PixelKit offers. */
export type OrderedDitherMode = "bayer-4" | "bayer-8";

/** Bayer threshold tile of side n (a power of two), values strictly between 0 and 1. */
function bayerTile(n: number): Float32Array {
  let tile = [0];
  for (let size = 1; size < n; size *= 2) {
    const next = new Array<number>(size * size * 4);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const v = 4 * tile[y * size + x];
        next[y * size * 2 + x] = v;
        next[y * size * 2 + x + size] = v + 2;
        next[(y + size) * size * 2 + x] = v + 3;
        next[(y + size) * size * 2 + x + size] = v + 1;
      }
    tile = next;
  }
  return Float32Array.from(tile, (v) => (v + 0.5) / (n * n));
}

const BAYER_4 = bayerTile(4);
const BAYER_8 = bayerTile(8);

/** Threshold (strictly between 0 and 1) of the Bayer pattern at pixel (x, y). */
export function orderedThreshold(mode: OrderedDitherMode, x: number, y: number): number {
  return mode === "bayer-4" ? BAYER_4[(y & 3) * 4 + (x & 3)] : BAYER_8[(y & 7) * 8 + (x & 7)];
}
