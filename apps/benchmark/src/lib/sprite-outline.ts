// Outlines for an indexed sprite.
//  - "outer": the package's 1-pixel outline of one fixed colour (addOuterOutline).
//  - "selective": the subject's own rim pixels switch to a darker palette colour of similar hue, so the
//    border takes its colour from what it surrounds. No colour is added to the palette. Not in the package:
//    the benchmark found it made light rims look dirty.

import { addOuterOutline, TRANSPARENT, type IndexedImage } from "@techbypixel/pixelkit";
import type { OutlineSettings } from "./pipeline-config.ts";

/** How much darker the rim colour should be than the colour it replaces. */
const RIM_LIGHTNESS = 0.62;
const RIM_CHROMA = 0.9;
/** Hue matters more than lightness when choosing the rim colour. */
const RIM_HUE_WEIGHT = 2;

/** True when the pixel at (x, y) has a transparent 4-neighbour; outside the image counts as transparent. */
function touchesTransparent(indices: Int16Array, width: number, height: number, x: number, y: number): boolean {
  const at = (nx: number, ny: number) => (nx < 0 || ny < 0 || nx >= width || ny >= height ? TRANSPARENT : indices[ny * width + nx]);
  return at(x - 1, y) < 0 || at(x + 1, y) < 0 || at(x, y - 1) < 0 || at(x, y + 1) < 0;
}

function selectiveOutline(image: IndexedImage): IndexedImage {
  const { width, height, palette } = image;
  const lab = palette.lab;
  const indices = image.indices.slice();
  // The darker stand-in for each palette colour is the same wherever it is used, so find it once.
  const rim = new Int16Array(palette.size);
  for (let c = 0; c < palette.size; c++) {
    const L = lab[c * 3] * RIM_LIGHTNESS, a = lab[c * 3 + 1] * RIM_CHROMA, b = lab[c * 3 + 2] * RIM_CHROMA;
    let best = c;
    let bestD = Infinity;
    for (let j = 0; j < palette.size; j++) {
      const dL = lab[j * 3] - L, da = lab[j * 3 + 1] - a, db = lab[j * 3 + 2] - b;
      const d = dL * dL + RIM_HUE_WEIGHT * (da * da + db * db);
      if (d < bestD) {
        bestD = d;
        best = j;
      }
    }
    rim[c] = lab[best * 3] < lab[c * 3] ? best : c;
  }
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const c = image.indices[i];
      if (c >= 0 && touchesTransparent(image.indices, width, height, x, y)) indices[i] = rim[c];
    }
  return { width, height, indices, palette };
}

/** The image with the chosen outline; the input is not changed. */
export function applyOutline(image: IndexedImage, settings: OutlineSettings): IndexedImage {
  if (settings.mode === "outer") return addOuterOutline(image, settings.colour);
  if (settings.mode === "selective") return selectiveOutline(image);
  return image;
}
