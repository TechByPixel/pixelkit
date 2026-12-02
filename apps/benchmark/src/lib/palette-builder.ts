// Picks the palette for a run: a ready-made one when the settings name it, otherwise one built from the
// image by the chosen quantizer. The OKLab quantizer is the package's; the RGB ones are the baselines.

import { quantizeOklab, type ColourSpace, type Palette, type Raster } from "@techbypixel/pixelkit";
import { medianCutKmeansRgb, medianCutRgb } from "./palette-quantizers-rgb.ts";
import type { PaletteSettings, QuantizerId } from "./pipeline-config.ts";
import { presetPalette } from "./preset-palettes.ts";

/** The colour space a quantizer works in; nearest-colour matching then uses the same space. */
export function quantizerSpace(quantizer: QuantizerId): ColourSpace {
  return quantizer === "kmeans-oklab" ? "oklab" : "rgb";
}

/** Palette for the visible pixels of `image`. */
export function buildPalette(image: Raster, settings: PaletteSettings, quantizer: QuantizerId): Palette {
  if (settings.presetId) {
    const preset = presetPalette(settings.presetId);
    if (preset) return preset;
  }
  const colours = Math.max(2, Math.min(255, Math.round(settings.colours)));
  switch (quantizer) {
    case "median-cut-rgb":
      return medianCutRgb(image, colours);
    case "median-cut-kmeans-rgb":
      return medianCutKmeansRgb(image, colours);
    case "kmeans-oklab":
      return quantizeOklab(image, colours);
  }
}
