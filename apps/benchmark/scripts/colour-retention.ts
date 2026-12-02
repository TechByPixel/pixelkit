// Two extra numbers for the benchmark report: how much of the source's colourfulness and of its light-dark
// contrast a result keeps. Both are ratios against the framed source (1 = same as the source). A result that
// averaged its colours comes out below 1 on both; a result above 1 has exaggerated the source.

import { nearestLab, rasterToOklab, srgbToOklab } from "@techbypixel/pixelkit";
import type { Palette, Raster } from "@techbypixel/pixelkit";

interface ColourStats {
  /** Mean OKLab chroma of the visible pixels. */
  chroma: number;
  /** Standard deviation of OKLab lightness of the visible pixels. */
  lightnessSpread: number;
}

export function colourStats(image: Raster): ColourStats {
  const lab = rasterToOklab(image);
  let weight = 0, chroma = 0, sumL = 0, sumL2 = 0;
  for (let i = 0; i < image.width * image.height; i++) {
    const w = image.data[i * 4 + 3] / 255;
    if (w === 0) continue;
    weight += w;
    chroma += Math.hypot(lab[i * 3 + 1], lab[i * 3 + 2]) * w;
    sumL += lab[i * 3] * w;
    sumL2 += lab[i * 3] * lab[i * 3] * w;
  }
  if (weight === 0) return { chroma: 0, lightnessSpread: 0 };
  const mean = sumL / weight;
  return { chroma: chroma / weight, lightnessSpread: Math.sqrt(Math.max(0, sumL2 / weight - mean * mean)) };
}

export interface Retention {
  chromaRatio: number;
  contrastRatio: number;
}

export function retention(source: ColourStats, result: Raster): Retention {
  const out = colourStats(result);
  return {
    chromaRatio: source.chroma ? out.chroma / source.chroma : 0,
    contrastRatio: source.lightnessSpread ? out.lightnessSpread / source.lightnessSpread : 0,
  };
}

/**
 * How well a palette can represent the framed source: the mean OKLab distance from the source's visible
 * pixels (every third one, for speed) to their nearest palette colour. Lower is closer.
 */
export function paletteError(source: Raster, palette: Palette): number {
  const lab = [0, 0, 0];
  let total = 0, count = 0;
  for (let p = 0; p < source.data.length; p += 12) {
    if (source.data[p + 3] < 128) continue;
    srgbToOklab(source.data[p], source.data[p + 1], source.data[p + 2], lab, 0);
    const j = nearestLab(palette, lab[0], lab[1], lab[2]);
    total += Math.hypot(lab[0] - palette.lab[j * 3], lab[1] - palette.lab[j * 3 + 1], lab[2] - palette.lab[j * 3 + 2]);
    count++;
  }
  return count ? total / count : 0;
}
