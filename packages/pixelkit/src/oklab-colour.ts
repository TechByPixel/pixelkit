// Colour maths: sRGB bytes ↔ linear light ↔ OKLab (Björn Ottosson, 2020), palettes in both forms, and
// nearest-colour search. Averaging coverage happens in linear light; clustering and matching in OKLab.

import type { Palette, RgbaImage } from "./raster.ts";

/** The colour space in which a pixel is matched to its nearest palette colour. */
export type ColourSpace = "oklab" | "rgb";

/** sRGB byte (0–255) → linear light (0–1), as a lookup table. Internal: callers use srgbToLinear(). */
export const SRGB_TO_LINEAR: Float32Array = Float32Array.from({ length: 256 }, (_, v) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

/** sRGB byte (0–255) → linear light (0–1). */
export function srgbToLinear(byte: number): number {
  return SRGB_TO_LINEAR[byte];
}

/** Linear light (any value, clamped to 0–1) → sRGB byte. */
export function linearToSrgbByte(v: number): number {
  const c = v <= 0 ? 0 : v >= 1 ? 1 : v;
  const s = c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
  return Math.round(s * 255);
}

/** Linear RGB → OKLab, written to out[o..o+2]. */
export function linearToOklab(r: number, g: number, b: number, out: Float32Array | number[], o: number): void {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  out[o] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  out[o + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  out[o + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
}

/** sRGB bytes → OKLab, written to out[o..o+2]. */
export function srgbToOklab(r: number, g: number, b: number, out: Float32Array | number[], o: number): void {
  linearToOklab(SRGB_TO_LINEAR[r], SRGB_TO_LINEAR[g], SRGB_TO_LINEAR[b], out, o);
}

/** OKLab → linear RGB (may fall outside 0–1 for colours outside sRGB), written to out[o..o+2]. */
export function oklabToLinear(L: number, a: number, b: number, out: Float32Array | number[], o: number): void {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  out[o] = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  out[o + 1] = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  out[o + 2] = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
}

const scratch = new Float32Array(3);

/** OKLab → sRGB bytes, written to out[o..o+2]. */
export function oklabToSrgb(L: number, a: number, b: number, out: Uint8Array | Uint8ClampedArray | number[], o: number): void {
  oklabToLinear(L, a, b, scratch, 0);
  out[o] = linearToSrgbByte(scratch[0]);
  out[o + 1] = linearToSrgbByte(scratch[1]);
  out[o + 2] = linearToSrgbByte(scratch[2]);
}

/** OKLab of every pixel of a raster, 3 values per pixel. Fully transparent pixels are left at 0. */
export function rasterToOklab(r: RgbaImage): Float32Array {
  const lab = new Float32Array(r.width * r.height * 3);
  const d = r.data;
  for (let i = 0, p = 0; p < d.length; i += 3, p += 4) {
    if (d[p + 3] === 0) continue;
    srgbToOklab(d[p], d[p + 1], d[p + 2], lab, i);
  }
  return lab;
}

/**
 * A palette from sRGB bytes (3 per colour). By default duplicates are removed and the colours are sorted dark
 * to light; with `keepOrder` every entry is kept, duplicates included, in the order given, so palette index i
 * is the caller's colour i.
 */
export function paletteFromRgb(rgb: ArrayLike<number>, options: { keepOrder?: boolean } = {}): Palette {
  const seen = new Set<number>();
  const colours: { key: number; lab: number[] }[] = [];
  for (let i = 0; i + 2 < rgb.length; i += 3) {
    const key = (rgb[i] << 16) | (rgb[i + 1] << 8) | rgb[i + 2];
    if (!options.keepOrder && seen.has(key)) continue;
    seen.add(key);
    const lab = [0, 0, 0];
    srgbToOklab(rgb[i], rgb[i + 1], rgb[i + 2], lab, 0);
    colours.push({ key, lab });
  }
  if (!options.keepOrder) colours.sort((p, q) => p.lab[0] - q.lab[0] || p.key - q.key);
  const out: Palette = { size: colours.length, rgb: new Uint8Array(colours.length * 3), lab: new Float32Array(colours.length * 3) };
  colours.forEach((c, i) => {
    out.rgb[i * 3] = c.key >> 16;
    out.rgb[i * 3 + 1] = (c.key >> 8) & 255;
    out.rgb[i * 3 + 2] = c.key & 255;
    out.lab.set(c.lab, i * 3);
  });
  return out;
}

/** A palette from OKLab colours (3 per colour). Colours are rounded to sRGB bytes first, so both forms agree. */
export function paletteFromLab(lab: Float32Array | number[]): Palette {
  const rgb = new Uint8Array(lab.length);
  for (let i = 0; i + 2 < lab.length; i += 3) oklabToSrgb(lab[i], lab[i + 1], lab[i + 2], rgb, i);
  return paletteFromRgb(rgb);
}

/** Index of the palette colour closest to an OKLab colour. Ties go to the lower index. */
export function nearestLab(palette: Palette, L: number, a: number, b: number): number {
  const lab = palette.lab;
  let best = 0;
  let bestD = Infinity;
  for (let j = 0, o = 0; j < palette.size; j++, o += 3) {
    const dL = L - lab[o], da = a - lab[o + 1], db = b - lab[o + 2];
    const d = dL * dL + da * da + db * db;
    if (d < bestD) {
      bestD = d;
      best = j;
    }
  }
  return best;
}

/** Index of the palette colour closest to an sRGB colour by plain RGB distance. Ties go to the lower index. */
export function nearestRgb(palette: Palette, r: number, g: number, b: number): number {
  const rgb = palette.rgb;
  let best = 0;
  let bestD = Infinity;
  for (let j = 0, o = 0; j < palette.size; j++, o += 3) {
    const dr = r - rgb[o], dg = g - rgb[o + 1], db = b - rgb[o + 2];
    const d = dr * dr + dg * dg + db * db;
    if (d < bestD) {
      bestD = d;
      best = j;
    }
  }
  return best;
}

/** OKLab distance between two palette colours. */
export function paletteDistance(palette: Palette, i: number, j: number): number {
  const lab = palette.lab;
  return Math.hypot(lab[i * 3] - lab[j * 3], lab[i * 3 + 1] - lab[j * 3 + 1], lab[i * 3 + 2] - lab[j * 3 + 2]);
}
